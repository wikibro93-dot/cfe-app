export const MAX_DISH_IMAGES = 4;

export function normalizeDishImages(images: unknown, fallbackImage?: string | null): string[] {
  const list = Array.isArray(images) ? images : [];
  const cleaned = list
    .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
    .map((u) => u.trim());
  const unique = Array.from(new Set(cleaned));
  if (unique.length === 0 && fallbackImage) unique.push(fallbackImage);
  return unique.slice(0, MAX_DISH_IMAGES);
}

export function getDishImages(dish: { image?: string | null; images?: string[] | null }): string[] {
  return normalizeDishImages(dish.images, dish.image);
}

export function firstDishImage(dish: { image?: string | null; images?: string[] | null }): string | null {
  return getDishImages(dish)[0] ?? null;
}

export function validateDishImages(images: unknown): string | null {
  if (!Array.isArray(images)) return null;
  if (images.length > MAX_DISH_IMAGES) return `You can add up to ${MAX_DISH_IMAGES} photos per dish`;
  return null;
}
