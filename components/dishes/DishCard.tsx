"use client";

import { useState } from "react";
import { MapPin, Clock, Star, Zap, Heart } from "lucide-react";
import { formatPickupDayLabel, formatPickupRange } from "@/lib/pickup-time";
import { useAppStore } from "@/store/appStore";
import { t } from "@/lib/i18n";
import { distanceFromViewer, formatDistance, resolveViewerLocationWithFallback } from "@/lib/geo";
import Link from "next/link";
import Image from "next/image";

interface DishCardProps {
  dish: {
    id: string;
    title: string;
    description?: string;
    image?: string;
    category: string;
    servings: number;
    priceCredits: number;
    priceMoney?: number;
    currency?: string;
    status: string;
    pickupFrom: string;
    pickupTo: string;
    latitude: number;
    longitude: number;
    city: string;
    address?: string;
    isSwappable: boolean;
    isFree: boolean;
    tags: string[];
    cook: {
      id: string;
      name: string;
      avatar?: string;
      isVerifiedCook: boolean;
      rating?: number;
    };
  };
}

export function DishCard({ dish }: DishCardProps) {
  const { user, userLocation, setFavoriteDish, favoriteDishes } = useAppStore();
  const [imageError, setImageError] = useState(false);
  const isFavorite = favoriteDishes.includes(dish.id);
  const isOwner = user?.id === dish.cook.id;

  // P4: distance from the viewer — device location first, then the saved
  // area, then the viewer's saved city centre (never an error). Only the
  // distance is shown — never the exact address or exact pin.
  const viewerLocation = resolveViewerLocationWithFallback(userLocation, user).point;
  const distance = distanceFromViewer(viewerLocation, dish.latitude, dish.longitude);

  const handleCardClick = () => {
    window.location.href = `/dish/${dish.id}`;
  };

  const handleFavorite = (e: React.MouseEvent) => {
    e.stopPropagation();
    setFavoriteDish(dish.id, !isFavorite);
  };

  const handleChat = (e: React.MouseEvent) => {
    e.stopPropagation();
    window.location.href = `/chat/${dish.id}`;
  };

  const handleOfferSwap = (e: React.MouseEvent) => {
    e.stopPropagation();
    window.location.href = `/swaps/new?dishId=${dish.id}`;
  };

  const handleEdit = (e: React.MouseEvent) => {
    e.stopPropagation();
    window.location.href = `/dish/${dish.id}/edit`;
  };

  const statusColor =
    dish.status === "AVAILABLE"
      ? "bg-green-500"
      : dish.status === "RESERVED"
        ? "bg-yellow-500"
        : dish.status === "PICKED_UP"
          ? "bg-blue-500"
          : "bg-stone-400";

  const pickupTime = formatPickupRange(dish.pickupFrom, dish.pickupTo);
  const pickupDay = formatPickupDayLabel(dish.pickupFrom);

  return (
    <article
      onClick={handleCardClick}
      className="group relative bg-white rounded-3xl overflow-hidden shadow-sm hover:shadow-xl hover:-translate-y-0.5 transition-all duration-300 border border-stone-100 cursor-pointer flex flex-col h-full"
    >
      <div className="relative h-48 overflow-hidden">
        <div className="relative w-full h-full">
          {dish.image && !imageError ? (
            <Image
              src={dish.image}
              alt={dish.title}
              fill
              sizes="(max-width: 768px) 100vw, (max-width: 1024px) 50vw, 33vw"
              className="object-cover group-hover:scale-110 transition-transform duration-500"
              onError={() => setImageError(true)}
            />
          ) : (
            <div className="w-full h-full bg-linear-to-br from-green-50 via-emerald-50 to-teal-50 flex items-center justify-center">
              <span className="text-7xl">🍽️</span>
            </div>
          )}
        </div>
        <button
          onClick={handleFavorite}
          className="absolute top-3 right-3 z-10 p-2.5 bg-white/95 backdrop-blur-sm rounded-full shadow-md hover:scale-110 active:scale-95 transition-transform"
          aria-label={isFavorite ? "Remove from favorites" : "Add to favorites"}
        >
          <Heart size={18} className={isFavorite ? "fill-red-500 text-red-500" : "text-stone-600"} />
        </button>
        <div className="absolute bottom-3 left-3 z-10">
          <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold text-white shadow-lg backdrop-blur-sm ${statusColor}`}>
            <span className="w-1.5 h-1.5 bg-white rounded-full animate-pulse" />
            {dish.status.replace("_", " ")}
          </span>
        </div>
        {dish.isFree && (
          <div className="absolute top-3 left-3 z-10">
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold text-white bg-green-600 shadow-lg backdrop-blur-sm">
              <Zap size={11} /> Free
            </span>
          </div>
        )}
        {dish.tags && dish.tags.length > 0 && (
          <div className="absolute bottom-3 right-3 z-10 flex flex-wrap justify-end gap-1 max-w-[60%] pointer-events-none">
            {dish.tags.slice(0, 2).map((tag) => (
              <span key={tag} className="px-2 py-1 rounded-full text-[10px] font-bold text-white bg-black/50 backdrop-blur-sm">
                {tag}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="p-4 flex-1 flex flex-col">
        <div className="flex items-start justify-between gap-2">
          <h3 className="font-bold text-stone-900 text-[15px] leading-snug line-clamp-2 flex-1">
            {dish.title}
          </h3>
          <div className="flex items-center gap-1 shrink-0 bg-amber-50 px-2 py-1 rounded-full">
            <Star size={12} className="text-amber-500 fill-amber-500" />
            <span className="text-xs font-bold text-amber-700">
              {dish.cook.rating ? dish.cook.rating.toFixed(1) : "New"}
            </span>
          </div>
        </div>

        <div className="mt-2 flex items-center gap-2 text-xs text-stone-500">
          <span className="font-semibold text-stone-700 flex items-center gap-1">
            {dish.cook.avatar ? (
              <Image src={dish.cook.avatar} alt={dish.cook.name} width={16} height={16} className="rounded-full" />
            ) : (
              <span className="w-4 h-4 rounded-full bg-green-100 text-green-700 flex items-center justify-center text-[10px] font-bold">
                {dish.cook.name.charAt(0)}
              </span>
            )}
            {dish.cook.name}
          </span>
          {dish.cook.isVerifiedCook && <span className="text-green-600 font-bold">✓</span>}
          <span className="text-stone-300">•</span>
          <span className="flex items-center gap-1">
            <MapPin size={12} /> {dish.city}
          </span>
          {distance !== null && (
            <>
              <span className="text-stone-300">•</span>
              <span className="text-green-700 font-semibold">📍 {formatDistance(distance)}</span>
            </>
          )}
        </div>

        <div className="mt-2 flex items-center gap-1.5 text-xs text-stone-500">
          <Clock size={13} className="text-stone-400" />
          <span className="font-medium">
            {pickupDay} · {pickupTime}
          </span>
        </div>

        <div className="mt-3 pt-3 border-t border-stone-100 flex items-center justify-between">
          <div>
            <span className="text-lg font-extrabold text-green-700">
              {dish.isFree ? "Free" : `${dish.priceCredits} credits`}
            </span>
            <span className="text-xs text-stone-400 ml-1">
              · {dish.servings} serving{dish.servings !== 1 ? "s" : ""}
            </span>
          </div>
          {isOwner ? (
            <button
              onClick={handleEdit}
              className="bg-stone-900 text-white text-xs font-bold px-4 py-2 rounded-full hover:bg-stone-700 active:scale-95 transition-all"
            >
              Edit Dish
            </button>
          ) : (
            <div className="flex gap-1.5">
              <button
                onClick={handleChat}
                className="bg-white text-stone-700 border border-stone-200 text-xs font-bold px-3.5 py-2 rounded-full hover:border-green-500 hover:text-green-700 active:scale-95 transition-all"
              >
                💬 Chat
              </button>
              <button
                onClick={handleOfferSwap}
                className="bg-green-600 text-white text-xs font-bold px-3.5 py-2 rounded-full hover:bg-green-700 active:scale-95 transition-all"
              >
                🔄 Swap
              </button>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

export default DishCard;
