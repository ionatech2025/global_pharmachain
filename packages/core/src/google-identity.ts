/**
 * Whether Google vouches for the address in an ID token, so the token may stand in for
 * owning that mailbox. Google's rule
 * (https://developers.google.com/identity/gsi/web/guides/verify-google-id-token): the
 * address is verified AND it is a Gmail address or belongs to a Google Workspace domain
 * (the `hd` claim). Any other address was checked by Google once, at sign-up, and may have
 * changed hands since.
 */
export function googleIsAuthoritative(claims: {
  email: string;
  email_verified?: boolean;
  hd?: string;
}): boolean {
  return (
    claims.email_verified === true &&
    (claims.email.toLowerCase().endsWith("@gmail.com") || Boolean(claims.hd))
  );
}
