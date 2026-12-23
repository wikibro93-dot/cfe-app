"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Clock, MapPin, Users, Star, Zap, MessageSquare } from "lucide-react";
import { useAppStore } from "@/store/appStore";
import { Button } from "@/components/ui/Button";
import { ShareWhatsAppLocation } from "@/components/ShareWhatsAppLocation";
import { Input } from "@/components/ui/Input";
import { formatPickupDayLabel, formatPickupRange } from "@/lib/pickup-time";
import { distanceFromViewer, formatDistance, resolveViewerLocation } from "@/lib/geo";
import toast from "react-hot-toast";
import Link from "next/link";
import dynamic from "next/dynamic";

const DishMap = dynamic(
  () => import("@/components/map/DishMap").then((m) => m.DishMap),
  { ssr: false, loading: () => <div className="h-48 animate-shimmer rounded-2xl" /> }
);

const CATEGORY_EMOJI: Record<string, string> = {
  MAIN_COURSE: "🍛", APPETIZER: "🥗", DESSERT: "🍰", BREAKFAST: "🍳",
  SNACK: "🍿", BEVERAGE: "☕", BAKED_GOODS: "🥐", SOUP: "🍲", SALAD: "🥙", OTHER: "🍽️",
};

export default function DishDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { user, setUser, userLocation } = useAppStore();

  // B6: the dish route has no AuthGuard, so load the session user into the
  // store when it is empty — BottomNav only renders for a signed-in user.
  useEffect(() => {
    if (user) return;
    let cancelled = false;
    fetch("/api/auth/me", { credentials: "same-origin" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data) setUser(data as any);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user, setUser]);

  const [swapType, setSwapType] = useState<"CREDITS" | "DIRECT" | "FREE">("CREDITS");
  const [message, setMessage] = useState("");
  const [requesting, setRequesting] = useState(false);
  const [showSwapModal, setShowSwapModal] = useState(false);

  const { data: dish, isLoading } = useQuery({
    queryKey: ["dish", id],
    queryFn: async () => {
      // Auth is the httpOnly cookie — no token header is sent.
      const res = await fetch(`/api/dishes/${id}`, { credentials: "same-origin" });
      if (!res.ok) throw new Error("Dish not found");
      return res.json();
    },
  });

  const handleRequestSwap = async () => {
    if (!user) {
      router.push("/login");
      return;
    }
    setRequesting(true);
    try {
      const res = await fetch("/api/swaps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ dishId: dish.id, type: swapType, message: message.trim() || undefined }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Swap request failed");
      toast.success("Swap requested! 🎉");
      router.push(`/swaps/${data.swap.id}`);
    } catch (error: any) {
      toast.error(error.message || "Swap request failed");
    } finally {
      setRequesting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="max-w-lg mx-auto px-4 pt-5 space-y-5">
        <div className="h-64 animate-shimmer rounded-2xl" />
        <div className="h-6 animate-shimmer rounded w-3/4" />
        <div className="h-4 animate-shimmer rounded w-1/2" />
        <div className="h-20 animate-shimmer rounded-xl" />
      </div>
    );
  }

  if (!dish) {
    return (
      <div className="max-w-lg mx-auto px-4 py-10 text-center">
        <div className="text-6xl mb-4">😕</div>
        <h1 className="text-xl font-bold text-stone-900 mb-2">Dish not found</h1>
        <p className="text-stone-500 mb-6">This dish may have been removed.</p>
        <Link href="/feed">
          <Button>Back to Feed</Button>
        </Link>
      </div>
    );
  }

  const isOwnDish = user?.id === dish.cookId;
  const isAvailable = dish.status === "AVAILABLE";
  const canSwap = isAvailable && !isOwnDish;

  // P4: distance from the viewer's granted location, falling back to their
  // saved area; hidden entirely when neither is available (never an error).
  const viewerLocation = resolveViewerLocation(userLocation, user);
  const distance = distanceFromViewer(viewerLocation, dish.latitude, dish.longitude);

  return (
    <div className="max-w-lg mx-auto px-4 pt-5 space-y-5">
      {/* B6: visible back control — the overlay button used router.back(),
          which is a dead end on a direct load with no history. */}
      <Link href="/feed" className="inline-flex items-center gap-1 text-sm font-semibold text-stone-600 hover:text-emerald-700">
        <ArrowLeft size={16} />
        Back to Feed
      </Link>

      {/* Image */}
      <div className="relative h-64 rounded-2xl overflow-hidden bg-gradient-to-br from-green-50 to-emerald-100">
        {dish.image ? (
          <img src={dish.image} alt={dish.title} className="w-full h-full object-cover" />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center">
            <span className="text-8xl">{CATEGORY_EMOJI[dish.category] || "🍽️"}</span>
          </div>
        )}
        <div className="absolute top-3 left-3">
          <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${dish.status === "AVAILABLE" ? "bg-green-100 text-green-700" : "bg-stone-100 text-stone-600"}`}>
            {dish.status}
          </span>
        </div>
        {dish.isFree && (
          <div className="absolute top-3 right-3 bg-green-500 text-white text-xs font-bold px-2.5 py-1 rounded-full">
            FREE
          </div>
        )}
      </div>

      {/* Title + price */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-stone-900 leading-tight">{dish.title}</h1>
          <p className="text-sm text-stone-500 mt-1">{dish.description}</p>
        </div>
        <div className="shrink-0 text-right">
          {dish.isFree ? (
            <span className="text-green-600 font-bold text-lg">Free</span>
          ) : (
            <div>
              <div className="text-green-600 font-bold text-lg">{dish.priceCredits} cr</div>
              {dish.priceMoney && <div className="text-xs text-stone-400">or Rs. {dish.priceMoney}</div>}
            </div>
          )}
        </div>
      </div>

      {/* Meta grid */}
      <div className="grid grid-cols-2 gap-3">
        {[
          { icon: Clock, label: "Pickup", value: formatPickupDayLabel(dish.pickupFrom) + " " + formatPickupRange(dish.pickupFrom, dish.pickupTo) },
          { icon: MapPin, label: "Location", value: dish.address || dish.city },
          { icon: Users, label: "Servings", value: `${dish.servings} servings` },
          { icon: Star, label: "Category", value: `${CATEGORY_EMOJI[dish.category]} ${dish.category.replace("_", " ")}` },
        ].map((item) => (
          <div key={item.label} className="bg-white rounded-xl p-3 border border-stone-100">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-400 mb-1">
              <item.icon size={13} />
              {item.label}
            </div>
            <div className="text-sm font-bold text-stone-900 leading-snug">{item.value}</div>
          </div>
        ))}
      </div>

      {/* Distance (P4): only the distance is shown, never the exact address. */}
      {distance !== null && (
        <div className="flex items-center gap-1.5 text-sm text-stone-600">
          <MapPin size={14} className="text-green-600" />
          <span className="font-semibold">{formatDistance(distance)}</span>
        </div>
      )}

      {/* Ingredients */}
      {dish.ingredients && dish.ingredients.length > 0 && (
        <div>
          <h2 className="font-bold text-stone-900 mb-2">Ingredients</h2>
          <div className="flex flex-wrap gap-1.5">
            {dish.ingredients.map((ing: string) => (
              <span key={ing} className="text-xs bg-stone-100 text-stone-600 font-medium px-2.5 py-1 rounded-full">
                {ing}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Map */}
      {dish.latitude && dish.longitude && (
        <div>
          <h2 className="font-bold text-stone-900 mb-2">Location</h2>
          <DishMap
            value={{ lat: dish.latitude, lng: dish.longitude }}
            onChange={() => {}}
            readOnly={true}
            height="224px"
          />
        </div>
      )}

      {/* Cook profile */}
      <div className="bg-white rounded-xl p-4 border border-stone-100 flex items-center gap-3">
        <div className="w-12 h-12 rounded-full bg-green-100 flex items-center justify-center text-lg font-bold text-green-700 shrink-0">
          {dish.cook.name[0].toUpperCase()}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="font-bold text-stone-900 truncate">{dish.cook.name}</span>
            {dish.cook.isVerifiedCook && <span className="text-xs text-green-600 font-bold">✓ Verified</span>}
          </div>
          <div className="text-xs text-stone-500">
            {dish.cook.badges?.length > 0 ? dish.cook.badges.join(" · ") : "Community cook"}
          </div>
        </div>
        {dish.cook.rating && (
          <div className="flex items-center gap-1 text-sm font-bold text-stone-900 shrink-0">
            <Star size={14} className="text-amber-400 fill-amber-400" />
            {dish.cook.rating}
          </div>
        )}
      </div>

      {/* Request swap */}
      {canSwap && (
        <div className="sticky bottom-20 bg-white rounded-2xl p-4 border border-stone-200 shadow-lg space-y-3">
          <div className="flex gap-2">
            {(["CREDITS", "DIRECT", "FREE"] as const).map((type) => (
              <button
                key={type}
                onClick={() => setSwapType(type)}
                className={`flex-1 py-2 rounded-xl text-sm font-bold transition-colors ${swapType === type ? "bg-green-600 text-white" : "bg-stone-100 text-stone-600"}`}
              >
                {type === "CREDITS" ? "💰 Credits" : type === "DIRECT" ? "🔄 Direct" : "🎁 Free"}
              </button>
            ))}
          </div>
          <Input
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Message to the cook (optional)"
            maxLength={200}
          />
          <Button onClick={handleRequestSwap} disabled={requesting} fullWidth>
            {requesting ? "Requesting..." : "Request Swap"}
          </Button>
        </div>
      )}

      {isOwnDish && (
        <div className="bg-blue-50 border border-blue-100 rounded-xl p-4 text-center">
          <p className="text-sm font-semibold text-blue-900">This is your dish</p>
          <Link href={`/dish/${dish.id}/edit`} className="text-sm font-bold text-blue-600 hover:underline">
            Edit dish →
          </Link>
        </div>
      )}

      {/* Public feed preview (B3): anonymous visitors see a sign-in prompt */}
      {!user && (
        <div className="bg-amber-50 border border-amber-100 rounded-xl p-4 text-center">
          <p className="text-sm font-semibold text-amber-900 mb-2">Sign in to request a swap</p>
          <Link href="/login">
            <Button size="sm">Sign In</Button>
          </Link>
        </div>
      )}

      {/* Share WhatsApp location */}
      <ShareWhatsAppLocation dish={dish} />

      {/* Chat */}
      {user && !isOwnDish && (
        <Link href={`/swaps?dish=${dish.id}`} className="flex items-center justify-center gap-2 text-sm font-semibold text-green-700 hover:text-green-800 py-2">
          <MessageSquare size={16} />
          View your swaps for this dish
        </Link>
      )}
    </div>
  );
}
