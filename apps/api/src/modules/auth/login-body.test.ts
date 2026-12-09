import { beforeAll, describe, expect, test } from "bun:test";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";

/**
 * POST /auth/login takes exactly one first factor. These cases are all decided before
 * any account is looked up, so they run without a database.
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

async function login(payload: Record<string, unknown>) {
  const res = await app.inject({ method: "POST", url: "/auth/login", payload });
  return { status: res.statusCode, code: res.json().error?.code as string | undefined };
}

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
