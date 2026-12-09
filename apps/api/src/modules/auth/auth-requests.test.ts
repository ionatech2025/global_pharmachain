import { beforeAll, describe, expect, test } from "bun:test";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";

/**
 * How sign-in and registration bodies reach the service. Every case here is decided
 * before any account is looked up, so they run without a database.
 */

let app: NestFastifyApplication;

beforeAll(async () => {
  process.env.DATABASE_URL ??= "postgresql://localhost:5432/pharmachain";
  process.env.AUTH_SECRET ??= "test-secret-at-least-16-chars";
  process.env.JOBS_IN_PROCESS = "false";
  delete process.env.GOOGLE_CLIENT_ID;
  const { createApp } = await import("../../bootstrap");
  app = await createApp();
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});

async function post(url: string, payload: Record<string, unknown>) {
  const res = await app.inject({ method: "POST", url, payload });
  return { status: res.statusCode, code: res.json().error?.code as string | undefined };
}
const login = (payload: Record<string, unknown>) => post("/auth/login", payload);

describe("login body", () => {
  test("a Google token reaches verification, which is off without a client ID", async () => {
    expect(await login({ googleIdToken: "eyJhbGciOiJSUzI1NiJ9.e30.sig" })).toEqual({
      status: 404,
      code: "GOOGLE_DISABLED",
    });
  });

  test("a body naming no first factor is refused like a wrong password", async () => {
    expect(await login({ email: "ops@nilepharma.demo" })).toEqual({
      status: 401,
      code: "UNAUTHORIZED",
    });
  });

  test("a body naming two first factors is refused like a wrong password", async () => {
    expect(await login({ email: "ops@nilepharma.demo", password: "x", otp: "123456" })).toEqual({
      status: 401,
      code: "UNAUTHORIZED",
    });
    expect(await login({ googleIdToken: "eyJ.e30.sig", password: "x" })).toEqual({
      status: 401,
      code: "UNAUTHORIZED",
    });
  });
});

describe("register body", () => {
  const company = {
    name: "Kampala Pharma Ltd",
    type: "SUPPLIER",
    country: "Uganda",
    registrationNumber: "UG-123456",
    address: "12 Industrial Area, Kampala",
    contactPhone: "+256700000000",
  };

  test("a Google sign-up without a password reaches verification", async () => {
    expect(
      await post("/auth/register", {
        company,
        admin: { name: "John Mutebi", email: "mutebijohn@gmail.com" },
        googleIdToken: "eyJhbGciOiJSUzI1NiJ9.e30.sig",
      }),
    ).toEqual({ status: 404, code: "GOOGLE_DISABLED" });
  });

  test("without a Google token the password is still required", async () => {
    expect(
      await post("/auth/register", {
        company,
        admin: { name: "John Mutebi", email: "mutebijohn@gmail.com" },
      }),
    ).toEqual({ status: 400, code: "VALIDATION_ERROR" });
  });
});
