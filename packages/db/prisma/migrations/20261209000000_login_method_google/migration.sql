-- Sign-in with a Google ID token is recorded in the login activity as its own method.
ALTER TYPE "LoginMethod" ADD VALUE IF NOT EXISTS 'GOOGLE';

-- ADR-0009: Google sign-in joins only an account whose address was proven by a step that
-- also replaced every earlier credential. A link shown to whoever issued it proves nothing:
-- bulk-onboarding setup links (7 days; every other reset token lives an hour) and
-- invitations whose email failed, as their audit row records.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "emailVerifiedAt" TIMESTAMP(3);
ALTER TABLE "PasswordResetToken" ADD COLUMN IF NOT EXISTS "linkHandedOut" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Invite" ADD COLUMN IF NOT EXISTS "linkHandedOut" BOOLEAN NOT NULL DEFAULT false;

UPDATE "PasswordResetToken" SET "linkHandedOut" = true
WHERE "expiresAt" - "createdAt" > interval '1 day' AND NOT "linkHandedOut";

UPDATE "Invite" i SET "linkHandedOut" = true
FROM "AuditLog" a
WHERE a.action = 'member.invite' AND a."entityId" = i.id::text
  AND a."newValues"->>'emailSent' = 'false' AND NOT i."linkHandedOut";

-- Backfilled from the two proving steps that leave a record, a consumed reset token and an
-- accepted invitation (the later one wins). Only fills empty values, so re-running the
-- statement changes nothing.

UPDATE "User" u
SET "emailVerifiedAt" = proof.at
FROM (
  SELECT u2.id, GREATEST(
    (SELECT max(t."consumedAt") FROM "PasswordResetToken" t
     WHERE t."userId" = u2.id AND NOT t."linkHandedOut"),
    (SELECT max(i."acceptedAt") FROM "Invite" i
     WHERE lower(i.email) = u2.email AND NOT i."linkHandedOut")
  ) AS at
  FROM "User" u2
) proof
WHERE proof.id = u.id AND proof.at IS NOT NULL AND u."emailVerifiedAt" IS NULL;
