-- Additive: main keeps working after this runs.
ALTER TABLE "users" ADD COLUMN "isAnonymous" BOOLEAN NOT NULL DEFAULT false;
