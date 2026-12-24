-- Add optional offeredDishId to Swap so a DIRECT swap records the dish
-- the requester offers in return. Nullable: swaps of other types and
-- pre-existing direct swaps have no offered dish.
ALTER TABLE "Swap" ADD COLUMN "offeredDishId" TEXT;

-- Foreign key to Dish; deleting the offered dish clears the reference
-- instead of deleting the swap.
ALTER TABLE "Swap" ADD CONSTRAINT "Swap_offeredDishId_fkey" FOREIGN KEY ("offeredDishId") REFERENCES "Dish"("id") ON DELETE SET NULL ON UPDATE CASCADE;
