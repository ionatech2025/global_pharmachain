export type GoogleJoinRefusal = "NO_ACCOUNT" | "EMAIL_UNCONFIRMED";

/**
 * Whether a verified Google identity may sign in to the account its address names.
 * Registration never confirms an address, so an account registered under someone else's
 * address may still carry the registrant's password. Google therefore joins only an account
 * whose address was proven by a step that also replaced every earlier credential
 * (`emailVerifiedAt`: an accepted invitation, a password reset, a Google sign-up). ADR-0009.
 */
export function googleJoinRefusal(
  user: { status: string; emailVerifiedAt: Date | null } | null,
): GoogleJoinRefusal | null {
  if (user?.status !== "ACTIVE") return "NO_ACCOUNT";
  return user.emailVerifiedAt ? null : "EMAIL_UNCONFIRMED";
}

// Safe to be specific: Google has just proved the caller owns this address, so each answer
// tells them only about their own account, never about a stranger's.
export const GOOGLE_JOIN_MESSAGES: Record<GoogleJoinRefusal, string> = {
  NO_ACCOUNT: "No account uses this Google address",
  // Someone may have registered under this address without owning it, so a person who never
  // registered is sent to support rather than told to reset and adopt that account.
  EMAIL_UNCONFIRMED:
    "If you created this account, reset your password once, then continue with Google. If you never registered, contact support.",
};
