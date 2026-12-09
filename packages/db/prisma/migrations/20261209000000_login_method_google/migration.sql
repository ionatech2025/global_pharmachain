-- Sign-in with a Google ID token is recorded in the login activity as its own method.
ALTER TYPE "LoginMethod" ADD VALUE IF NOT EXISTS 'GOOGLE';

-- ADR-0009: Google sign-in joins only an account whose address was proven by a step that
-- also replaced every earlier credential. A link shown to whoever issued it proves nothing:
-- bulk-onboarding setup links (7 days; every other reset token lives an hour) and any
-- invitation whose audit row does not record a delivered email (fail closed).
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "emailVerifiedAt" TIMESTAMP(3);
ALTER TABLE "PasswordResetToken" ADD COLUMN IF NOT EXISTS "linkHandedOut" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Invite" ADD COLUMN IF NOT EXISTS "linkHandedOut" BOOLEAN NOT NULL DEFAULT false;

UPDATE "PasswordResetToken" SET "linkHandedOut" = true
WHERE "expiresAt" - "createdAt" > interval '1 day' AND NOT "linkHandedOut";

UPDATE "Invite" i SET "linkHandedOut" = true
WHERE NOT i."linkHandedOut" AND NOT EXISTS (
  SELECT 1 FROM "AuditLog" a
  WHERE a.action = 'member.invite' AND a."entityId" = i.id::text
    AND a."newValues"->>'emailSent' = 'true'
);

-- As at runtime, the most recent credential change decides: a consumed reset token or an
-- accepted invitation proves the address only if no later one was handed out. A reset also
-- marks the user's other pending tokens consumed in the same instant, so events are compared
-- by the second and a handed-out one wins a tie. Only fills empty values, so re-running the
-- statement changes nothing.
UPDATE "User" u
SET "emailVerifiedAt" = latest.at
FROM (
  SELECT DISTINCT ON (e."userId") e."userId", e.at, e.handed
  FROM (
    SELECT t."userId", t."consumedAt" AS at, t."linkHandedOut" AS handed
    FROM "PasswordResetToken" t
    WHERE t."consumedAt" IS NOT NULL
    UNION ALL
    SELECT iu.id, i."acceptedAt", i."linkHandedOut"
    FROM "Invite" i
    JOIN "User" iu ON iu.email = lower(i.email)
    WHERE i."acceptedAt" IS NOT NULL
  ) e
  ORDER BY e."userId", date_trunc('second', e.at) DESC, e.handed DESC
) latest
WHERE latest."userId" = u.id AND NOT latest.handed AND u."emailVerifiedAt" IS NULL;
