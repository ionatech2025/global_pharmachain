import { describe, expect, test } from "bun:test";
import { emailSchema, inviteSchema, loginPasswordSchema, registerSchema } from "./auth";

const company = {
  name: "Kampala Pharma Ltd",
  type: "SUPPLIER" as const,
  country: "Uganda",
  registrationNumber: "UG-123456",
  address: "12 Industrial Area, Kampala",
  contactPhone: "+256700000000",
};

const admin = { name: "John Mutebi", password: "purple tractor sings" };

const register = (email: string) =>
  registerSchema.safeParse({ company, admin: { ...admin, email } });

describe("registration email (US-101)", () => {
  test("accepts a real work address", () => {
    expect(register("john.mutebi@kampalapharma.co.ug").success).toBe(true);
    expect(register("mutebijohn@gmail.com").success).toBe(true);
  });

  test("rejects a mistyped provider domain and names the intended one", () => {
    // The address is well-formed, so a plain format check passes it and the
    // verification mail is posted into a domain that does not accept mail.
    const result = register("mutebijohn@gmai.com");
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toContain("gmail.com");
  });

  test.each([
    "user@gmial.com",
    "user@gmail.co",
    "user@gmail.con",
    "user@yaho.com",
    "user@hotmial.com",
    "user@outlok.com",
    "user@icloud.co",
  ])("rejects %s", (email) => {
    expect(register(email).success).toBe(false);
  });

  test("rejects malformed addresses outright", () => {
    for (const email of [
      "mutebijohn",
      "mutebijohn@",
      "@gmail.com",
      "mutebijohn@gmail",
      "mutebijohn@@gmail.com",
      "mutebi john@gmail.com",
      "mutebijohn@gmail..com",
      ".mutebijohn@gmail.com",
      "mutebijohn@-gmail.com",
      "mutebijohn@gmail-.com",
      "",
    ]) {
      expect(register(email).success).toBe(false);
    }
  });

  test("a country-code domain that merely resembles a typo is fine", () => {
    // yahoo.co is a typo; yahoo.co.uk is a real mail domain.
    expect(register("user@yahoo.co.uk").success).toBe(true);
    expect(register("user@hotmail.co.uk").success).toBe(true);
  });

  test("invites get the same typo guard as registration", () => {
    expect(inviteSchema.safeParse({ email: "clerk@gmai.com", role: "COMPANY_ADMIN" }).success).toBe(
      false,
    );
    expect(
      inviteSchema.safeParse({ email: "clerk@gmail.com", role: "COMPANY_ADMIN" }).success,
    ).toBe(true);
  });

  test("sign-in keeps the format check but not the typo guard", () => {
    // An account that already exists on a typo domain must stay reachable —
    // locking it out of sign-in would strand the user, not help them.
    expect(loginPasswordSchema.safeParse({ email: "user@gmai.com", password: "x" }).success).toBe(
      true,
    );
    expect(loginPasswordSchema.safeParse({ email: "not-an-email", password: "x" }).success).toBe(
      false,
    );
  });

  test("the shared email schema is reusable on its own", () => {
    expect(emailSchema.safeParse("ops@pharmachain.africa").success).toBe(true);
    expect(emailSchema.safeParse(`${"a".repeat(200)}@example.com`).success).toBe(false);
  });
});

describe("registration password or Google sign-up", () => {
  const withAdmin = (adminFields: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
    registerSchema.safeParse({
      company,
      admin: { name: "John Mutebi", email: "mutebijohn@gmail.com", ...adminFields },
      ...extra,
    });
  const passwordMessages = (result: ReturnType<typeof withAdmin>) =>
    (result.error?.issues ?? [])
      .filter((i) => i.path.join(".") === "admin.password")
      .map((i) => i.message);

  test("a Google sign-up needs no password", () => {
    expect(withAdmin({}, { googleIdToken: "eyJ.e30.sig" }).success).toBe(true);
  });

  test("without Google a password is required, in words", () => {
    expect(passwordMessages(withAdmin({}))).toEqual(["Choose a password, or sign up with Google"]);
  });

  test("an empty password field still gets the length message, not the missing one", () => {
    // The form's password input starts as "", so this is what a blank submit sends.
    const messages = passwordMessages(withAdmin({ password: "" }));
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatch(/at least 15 characters/);
  });

  test("an empty Google token does not stand in for a password", () => {
    expect(withAdmin({}, { googleIdToken: "" }).success).toBe(false);
  });
});
