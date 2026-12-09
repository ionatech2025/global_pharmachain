/** What a sign-in proves first: a password, an emailed code, or a Google ID token. */
export type FirstFactor =
  | { kind: "password"; email: string; password: string }
  | { kind: "otp"; email: string; otp: string }
  | { kind: "google"; idToken: string };

/**
 * The one first factor a login body names, or null when it names none or more than one.
 * A Google token carries its own address, so a body that also names an email is refused
 * rather than left to say which address is meant.
 */
export function firstFactorOf(body: {
  email?: string;
  password?: string;
  otp?: string;
  googleIdToken?: string;
}): FirstFactor | null {
  const { email, password, otp, googleIdToken } = body;
  if (googleIdToken) {
    return email || password || otp ? null : { kind: "google", idToken: googleIdToken };
  }
  if (!email || (password && otp)) return null;
  if (password) return { kind: "password", email, password };
  if (otp) return { kind: "otp", email, otp };
  return null;
}
