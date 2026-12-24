"use client";

import { useState } from "react";
import Image from "next/image";
import { getDishImages } from "@/lib/dish-images";

type DishImages = {
  image?: string | null;
  images?: string[] | null;
};

/**
 * Small photo gallery for a dish page: the first photo is shown large
 * and the rest appear as thumbnails that switch the main photo.
 * A dish with only its legacy single `image` shows just that photo.
 */
export function DishGallery({ dish, title }: { dish: DishImages; title: string }) {
  const images = getDishImages(dish);
  const [selected, setSelected] = useState(0);
  if (images.length === 0) return null;
  const currentIndex = Math.min(selected, images.length - 1);
  const current = images[currentIndex];
  return (
    <div>
      <div className="relative h-64 sm:h-80 bg-stone-100 overflow-hidden rounded-2xl">
        <Image
          key={current}
          src={current}
          alt={`${title} photo ${currentIndex + 1} of ${images.length}`}
          fill
          className="object-cover"
          priority
        />
      </div>
      {images.length > 1 && (
        <div className="flex gap-2 mt-2" aria-label="Dish photos">
          {images.map((src, i) => (
            <button
              key={`${src}-${i}`}
              type="button"
              onClick={() => setSelected(i)}
              aria-label={`View photo ${i + 1}`}
              aria-pressed={i === currentIndex}
              className={`relative h-16 w-16 overflow-hidden rounded-xl border-2 ${i === currentIndex ? "border-green-500" : "border-transparent"}`}
            >
              <Image src={src} alt={`${title} photo ${i + 1}`} fill className="object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
