-- Add emailVerified to User (M5: Facebook sign-in with no email).
-- True only when the email was verified by the sign-in provider; an address
-- added later in the profile stays false, and is never used to link accounts.
-- The repo applies schema changes with `npx prisma db push`, which picks up
-- this column from the schema; this migration records the same change.
ALTER TABLE "User" ADD COLUMN "emailVerified" BOOLEAN NOT NULL DEFAULT false;
