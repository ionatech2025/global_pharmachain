-- Sign-in with a Google ID token is recorded in the login activity as its own method.
ALTER TYPE "LoginMethod" ADD VALUE IF NOT EXISTS 'GOOGLE';

-- ADR-0009: Google sign-in joins only an account whose address was proven by a step that
-- also replaced every earlier credential. Backfilled from the two such steps that leave a
-- record: a consumed password-reset token and an accepted invitation (the later one wins).
-- Only fills empty values, so re-running the statement changes nothing.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "emailVerifiedAt" TIMESTAMP(3);

UPDATE "User" u
SET "emailVerifiedAt" = proof.at
FROM (
  SELECT u2.id, GREATEST(
    (SELECT max(t."consumedAt") FROM "PasswordResetToken" t WHERE t."userId" = u2.id),
    (SELECT max(i."acceptedAt") FROM "Invite" i WHERE lower(i.email) = u2.email)
  ) AS at
  FROM "User" u2
) proof
WHERE proof.id = u.id AND proof.at IS NOT NULL AND u."emailVerifiedAt" IS NULL;
