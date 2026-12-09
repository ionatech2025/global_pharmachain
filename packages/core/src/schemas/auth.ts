import { z } from "zod";
import { isKnownCountry } from "../countries";
import { COMPANY_ROLES, COMPANY_TYPES } from "../enums";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  passwordLength,
  passwordStructureProblem,
} from "../password-policy";

// Misspellings of the mail domains our users actually type. A plain format
// check cannot catch these — `user@gmai.com` is perfectly well-formed — but
// none of them is a real mailbox, so accepting one means the verification mail
// silently bounces and the account is stranded.
const DOMAIN_TYPOS: Record<string, string> = {
  "gmai.com": "gmail.com",
  "gmial.com": "gmail.com",
  "gmil.com": "gmail.com",
  "gamil.com": "gmail.com",
  "gnail.com": "gmail.com",
  "gmaul.com": "gmail.com",
  "gmaill.com": "gmail.com",
  "ggmail.com": "gmail.com",
  "gmail.co": "gmail.com",
  "gmail.cm": "gmail.com",
  "gmail.con": "gmail.com",
  "gmail.om": "gmail.com",
  "yaho.com": "yahoo.com",
  "yahooo.com": "yahoo.com",
  "yhaoo.com": "yahoo.com",
  "yahoo.co": "yahoo.com",
  "yahoo.con": "yahoo.com",
  "hotmai.com": "hotmail.com",
  "hotmial.com": "hotmail.com",
  "hotmall.com": "hotmail.com",
  "hotnail.com": "hotmail.com",
  "hotmail.co": "hotmail.com",
  "hotmail.con": "hotmail.com",
  "outlok.com": "outlook.com",
  "outloook.com": "outlook.com",
  "outllook.com": "outlook.com",
  "outlook.co": "outlook.com",
  "outlook.con": "outlook.com",
  "iclod.com": "icloud.com",
  "iclould.com": "icloud.com",
  "icloud.co": "icloud.com",
};

/**
 * Email format, a shade stricter than `z.email()` alone. Used everywhere an
 * address is entered.
 */
export const emailSchema = z
  .email("Enter a valid email address")
  .max(200, "Email address is too long")
  .refine(
    (value) =>
      !(value.split("@")[1] ?? "")
        .split(".")
        .some((label) => label.startsWith("-") || label.endsWith("-")),
    { message: "Enter a valid email address" },
  );

/**
 * Address for a NEW account (US-101 registration, US-202 invites). Adds the
 * typo guard on top of the format check so the form rejects a mistyped domain
 * before any API call is made. Sign-in and password-reset deliberately skip
 * this — an account that already exists must stay reachable.
 */
export const newAccountEmailSchema = emailSchema.superRefine((value, ctx) => {
  const domain = value.split("@")[1]?.toLowerCase() ?? "";
  const intended = DOMAIN_TYPOS[domain];
  if (intended) {
    ctx.addIssue({
      code: "custom",
      message: `Did you mean @${intended}? Mail sent to “${domain}” will not arrive.`,
    });
  }
});

// US-206, revised 2026-10-23 to NIST SP 800-63B-4 (see ../password-policy.ts): at least
// 15 characters, no character-type rules. The blocklist runs on the API, not here, so it
// is never shipped to browsers.
export const passwordSchema = z
  .string()
  .refine((p) => passwordLength(p) >= PASSWORD_MIN_LENGTH, {
    message: `Use at least ${PASSWORD_MIN_LENGTH} characters — a few unrelated words make a good passphrase`,
  })
  .refine((p) => passwordLength(p) <= PASSWORD_MAX_LENGTH, {
    message: `Use at most ${PASSWORD_MAX_LENGTH} characters`,
  })
  .superRefine((p, ctx) => {
    const problem = passwordStructureProblem(p);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  });

export const registerSchema = z
  .object({
    company: z.object({
      name: z.string().min(2).max(120),
      type: z.enum(COMPANY_TYPES),
      // The dropdown only guards the browser; the API must refuse a free-text
      // country too, and say so in words rather than a raw length error.
      country: z
        .string()
        .min(1, "Select your country")
        .refine(isKnownCountry, "Select a country from the list"),
      registrationNumber: z.string().min(2).max(64),
      address: z.string().min(4).max(240),
      // US-101 lists Phone among the captured registration fields.
      contactPhone: z.string().min(7, "At least 7 digits").max(32),
    }),
    admin: z.object({
      name: z.string().min(2).max(80),
      email: newAccountEmailSchema,
      // Left out only when signing up with Google. It must then be undefined: "" is
      // still checked as a password, so a blank field keeps its length message.
      password: passwordSchema.optional(),
    }),
    // "Sign up with Google": the API verifies the ID token and takes the admin's address
    // from it, so the account has no password.
    googleIdToken: z.string().min(1).max(4096).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.admin.password === undefined && !value.googleIdToken) {
      ctx.addIssue({
        code: "custom",
        path: ["admin", "password"],
        message: "Choose a password, or sign up with Google",
      });
    }
  });
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginPasswordSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
});

export const loginOtpSchema = z.object({
  email: emailSchema,
  otp: z.string().regex(/^\d{6}$/, "6-digit code"),
});

export const otpRequestSchema = z.object({ email: emailSchema });

export const forgotPasswordSchema = z.object({ email: emailSchema });

export const resetPasswordSchema = z.object({
  token: z.string().min(20).max(200),
  password: passwordSchema,
});

export const acceptInviteSchema = z.object({
  token: z.string().min(20).max(200),
  name: z.string().min(2).max(80),
  password: passwordSchema,
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(PASSWORD_MAX_LENGTH),
  newPassword: passwordSchema,
});

export const whatsappSchema = z.object({
  // E.164
  number: z.string().regex(/^\+[1-9]\d{6,14}$/, "Use international format, e.g. +256700000000"),
});

export const inviteSchema = z.object({
  email: newAccountEmailSchema,
  role: z.enum(COMPANY_ROLES),
});
