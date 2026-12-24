-- Add images list to Dish (additive only).
-- Existing rows get an empty array; the legacy "image" column is untouched,
-- so single-photo dishes keep working and are treated as the first photo.
ALTER TABLE "Dish" ADD COLUMN "images" TEXT[] NOT NULL DEFAULT '{}';
