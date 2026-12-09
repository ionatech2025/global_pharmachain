# Runbook: switching on Google sign-in

Google sign-in is **off** until `GOOGLE_CLIENT_ID` is set. While it is off, the
sign-in and registration pages show no Google button, and the API refuses a Google
sign-in with `GOOGLE_DISABLED`. ADR-0009 records how it works and why.

## 1. Apply the migration first

The API records Google sign-ins with the login method `GOOGLE`, which migration
`20261209000000_login_method_google` adds. Apply it before the code reaches
production: Actions › `db-migrate`, run on the release branch with
`confirm = migrate` (`docs/runbook-release-and-rollback.md`, section 2). Merging to
`main` deploys automatically once CI passes, so migrate before you merge.

If the code is released first, every Google sign-in fails with a 500 error when
the API writes the login record. Password and email-code sign-in are not affected.
Until `GOOGLE_CLIENT_ID` is set nobody can reach that path, so the order matters
only once the variable is set.

## 2. Create the OAuth client (Google Cloud console)

1. Open **Google Auth Platform** for the project that will own the client, and
   set up the **Branding** (app name, support email, logo) and the **Audience**.
   The audience must be **External** so that people outside your organization can
   sign in.
2. Under **Clients**, create a client of type **Web application**.
3. Under **Authorized JavaScript origins**, add each origin the site is served
   from, for example `https://www.pharmachainglobal.com`. For local testing, add
   both `http://localhost` and `http://localhost:3000`.
4. Leave **Authorized redirect URIs** empty. The button returns its token to the
   page, so there is no redirect.
5. Copy the **Client ID** (it ends in `.apps.googleusercontent.com`). There is no
   client secret to store.

Only the scopes `openid`, `email` and `profile` are used. They do not need
Google's app verification.

## 3. Set the variable and release

Set `GOOGLE_CLIENT_ID` to the client ID in the Vercel project's production
environment. The web pages and the API read the same variable at request time,
and the API runs inside the same deployment, so one setting serves both. Then
release with `scripts/deploy-vercel.sh`.

## 4. Check it

1. Open `/login` in a private window. The **Continue with Google** button shows
   above the password form.
2. Sign in with a Google account whose address belongs to an existing user who has
   accepted an invitation or reset their password. You land on the dashboard, or
   on the page you came from.
3. As a platform admin, open **Admin › Login activity**. The sign-in is listed
   with the method `GOOGLE`.
4. Sign in with a Gmail address that has no account. The page says that no
   account uses that address and links to registration.

## Who can use it

A Google sign-in opens the account whose email matches the Google address, but
only when Google is authoritative for that address. That means a `@gmail.com`
address, or an address on a Google Workspace domain. Anyone else is told to use
a password or an email code. A user who has a TOTP code or passkey set up still
has to give it after Google.

The account must also have proven its address in a way that replaced any earlier
password: an invitation accepted from its email, a password reset completed from its
email, or registration with Google. Registration with a password does not count,
because registration never confirms the address. Neither does a link someone else
saw: an invitation link shown to the inviter after its email failed, or a
bulk-onboarding setup link. A user in either case is told to reset their password
once with **Forgot password**. After that, Google sign-in works. This stops someone
who registered under another person's address from keeping a password to the account
that person then uses.

The message also tells anyone who never registered to contact support instead of
resetting. If someone reports that, treat the account as squatted: the company and
its members were set up by somebody else. Do not hand it over by resetting the
password.

An admin who registers with Google has no password. To change account security
settings that ask for the current password, they first set one with **Forgot
password**.

## Troubleshooting

| Symptom | Cause |
| --- | --- |
| No Google button | `GOOGLE_CLIENT_ID` is unset in this environment |
| Google's popup says the origin is not allowed (`origin_mismatch`) | The site's origin is missing from **Authorized JavaScript origins** |
| A blank popup window | A `Cross-Origin-Opener-Policy` of `same-origin`. Every page must send `same-origin-allow-popups` (`apps/web/next.config.ts`), because a client-side move to `/login` keeps the first page's header |
| "Google sign-in didn't complete" for everyone | The API's `GOOGLE_CLIENT_ID` differs from the client the button uses, so every token fails the audience check |
| "Reset your password once before using Google" | The account registered with a password and has never reset it (see "Who can use it") |
| Google sign-in returns a 500 error | Migration `20261209000000_login_method_google` has not been applied |
