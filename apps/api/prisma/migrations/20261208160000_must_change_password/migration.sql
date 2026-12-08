-- A new account, or one whose password an Admin reset, must choose its own password at sign-in.
-- Existing accounts keep working as they are.
ALTER TABLE "User" ADD COLUMN "mustChangePassword" BOOLEAN NOT NULL DEFAULT false;
