---
status: accepted
date: 2026-12-09
decision-makers: platform engineering
---

# ADR-0009: Google sign-in goes through the API's login pipeline, and matches accounts only where Google is authoritative

## Context and Problem Statement

People asked for a "Continue with Google" option on the sign-in and registration
pages. Sign-in today is email and password, or an emailed one-time code. Both go
through `POST /auth/login` on the API, which applies the per-account lockout, asks
for a second factor (TOTP or passkey, per `second-factor.ts`), refuses members of
suspended companies and writes a `LoginActivity` row. The web app's Auth.js
`Credentials` providers only forward the request and turn the API's answer into a
session.

Registration creates a company and its first admin in one step. Google can stand in
for the admin's email and password. It cannot supply the company's name, type,
country, registration number, address or phone.

How should Google sign-in fit into this without bypassing any of the checks the
password path makes, and which Global PharmaChain account should a Google identity
open?

## Decision Drivers

* Every check the password path makes also applies to Google: lockout, second
  factor, company suspension, the login audit.
* The API stays the one place that decides who may sign in.
* An account that requires a TOTP code or a passkey still requires it after Google.
* A Google identity must open an account only when it proves control of that
  account's email address at least as well as a password reset does.

## Considered Options

* Auth.js's Google OAuth provider (redirect flow, client ID and secret in the web app)
* Google Identity Services (GIS) button, with its ID token forwarded through a
  `Credentials` provider to `POST /auth/login`

## Decision Outcome

Chosen option: **the GIS button and an ID token forwarded to the API.**

The browser renders Google's button and receives a Google-signed ID token (a JWT).
The login page calls the Auth.js `Credentials` provider `google` with it. That
provider forwards the token to `POST /auth/login` as `googleIdToken`, the same way
the password provider forwards a password. The API
(`apps/api/src/lib/google-id-token.ts`) checks the signature against Google's
published keys, and checks `iss`, `exp` and `aud` (`aud` must equal
`GOOGLE_CLIENT_ID`). It then runs the unchanged login pipeline, with the token's
email as the account email and `GOOGLE` as the recorded login method.

The redirect flow was rejected because of the second factor. After Google's
redirect lands, a TOTP or passkey challenge would need the verified Google identity
carried to a second request, through a signed cookie and another provider. With the
GIS button the ID token stays in the page, so the login page's existing step-up code
retries with the token and the code or passkey assertion. The GIS option also needs
no client secret.

**Which account opens.** The API matches the token's email to `User.email`. It does
so only where Google is authoritative for that address, which is Google's own rule
for its ID tokens: `email_verified` is true, and either the address ends in
`@gmail.com` or the token carries an `hd` (Google Workspace) claim. For any other
address, such as a work address on another mail host that someone once registered
as a Google account, Google verified the address once and cannot vouch that the
person still controls it. Those sign-ins are refused with `GOOGLE_NOT_AUTHORITATIVE`,
and the page suggests a password or an email code instead. The rule lives in
`googleIsAuthoritative` in `@pharmachain/core`. The API enforces it. The web forms
use it only to warn early.

Matching by email rather than by Google's `sub` claim follows the platform's
existing trust model. Control of the mailbox already grants control of the account
through password reset, so a Google identity that is authoritative for the mailbox
grants no more than that.

**Registration.** The registration form fills the admin's name and email from the
token and hides the password field. The company fields stay required. The API takes
the email from the verified token, not from the form, and creates the admin with no
password. After registering, the form signs the admin in with the same token.

**Refusals the page may tell apart.** `NO_ACCOUNT` (no active account uses the
address) is safe to name, because the caller has just proved they own the address,
so it tells a stranger nothing. A bad or expired token reports `GOOGLE_TOKEN_INVALID`,
which names no account.

### Consequences

* Good: Google sign-in gets the lockout, second factor, suspension refusal and login
  audit with no second implementation of any of them.
* Good: Google sign-in is off until `GOOGLE_CLIENT_ID` is set. With it unset, the
  button does not render and the API answers `GOOGLE_DISABLED`.
* Neutral: `/login` and `/register` load Google's script. Their CSP allows
  `https://accounts.google.com/gsi/` for scripts, frames, styles and connections,
  and their `Cross-Origin-Opener-Policy` is `same-origin-allow-popups`, because
  Google's popup opens blank under `same-origin` in browsers without FedCM. Every
  other route keeps its existing policy.
* Bad: an admin who registers with Google has no password. Changing the password,
  turning TOTP off and removing a passkey ask for the current password, so that
  admin must first set one through **Forgot password**.
* Bad: a person whose account email is on a mail host other than Gmail or Google
  Workspace cannot use Google sign-in at all, even with a Google account on that
  address.
* Neutral: invite acceptance still sets a password. An invited member can use
  Google afterwards if their address qualifies.

### Confirmation

* `apps/api/src/lib/google-id-token.test.ts` signs tokens with a local key and checks
  that a Gmail and a Workspace token pass, and that a wrong audience, wrong issuer,
  expired token, wrong signing key, unverified email, non-authoritative address and
  missing `GOOGLE_CLIENT_ID` are each refused with their own reason.
* The `googleIsAuthoritative` tests in `@pharmachain/core` hold the authority rule.
* The `GOOGLE` login method needs migration `20261209000000_login_method_google`.
  Apply it before deploying the code that writes it (see
  `docs/runbook-google-sign-in.md`).
