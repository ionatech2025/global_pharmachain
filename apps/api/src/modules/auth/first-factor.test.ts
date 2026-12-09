import { describe, expect, test } from "bun:test";
import { firstFactorOf } from "./first-factor";

const email = "ops@nilepharma.demo";

describe("firstFactorOf", () => {
  test("a password sign-in", () => {
    expect(firstFactorOf({ email, password: "purple tractor sings" })).toEqual({
      kind: "password",
      email,
      password: "purple tractor sings",
    });
  });

  test("an emailed-code sign-in", () => {
    expect(firstFactorOf({ email, otp: "123456" })).toEqual({ kind: "otp", email, otp: "123456" });
  });

  test("a Google sign-in", () => {
    expect(firstFactorOf({ googleIdToken: "eyJ.token" })).toEqual({
      kind: "google",
      idToken: "eyJ.token",
    });
  });

  test("no factor at all", () => {
    expect(firstFactorOf({ email })).toBeNull();
    expect(firstFactorOf({})).toBeNull();
  });

  test("a password or code with no address", () => {
    expect(firstFactorOf({ password: "purple tractor sings" })).toBeNull();
    expect(firstFactorOf({ otp: "123456" })).toBeNull();
  });

  test("more than one factor", () => {
    expect(firstFactorOf({ email, password: "purple tractor sings", otp: "123456" })).toBeNull();
    expect(firstFactorOf({ googleIdToken: "eyJ.token", password: "x" })).toBeNull();
    expect(firstFactorOf({ googleIdToken: "eyJ.token", otp: "123456" })).toBeNull();
  });

  test("a Google token alongside an address", () => {
    expect(firstFactorOf({ googleIdToken: "eyJ.token", email })).toBeNull();
  });
});
