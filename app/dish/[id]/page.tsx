"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query"; import { getDishImages } from "@/lib/dish-images";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Clock, MapPin, Users, Star, Zap, MessageSquare } from "lucide-react";
import { useAppStore } from "@/store/appStore";
import { Button } from "@/components/ui/Button";
import { ShareWhatsAppLocation } from "@/components/ShareWhatsAppLocation";
import { Input } from "@/components/ui/Input";
import { formatPickupDayLabel, formatPickupRange } from "@/lib/pickup-time";
import { distanceFromViewer, formatDistance, describeViewerLocationSource, resolveViewerLocation } from "@/lib/geo";
import { MAX_SWAP_DISTANCE_KM } from "@/lib/swap-distance";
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
  const { user, setUser, userLocation, userLocationApproximate } = useAppStore();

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
    return () => { cancelled = true; };
  }, [user, setUser]);

  const [swapType, setSwapType] = useState<"CREDITS" | "DIRECT" | "FREE">("CREDITS");
  const [message, setMessage] = useState("");
  const [requesting, setRequesting] = useState(false);
  const [showSwapModal, setShowSwapModal] = useState(false);
  const [selectedImage, setSelectedImage] = useState(0);
  const [myDishes, setMyDishes] = useState<any[]>([]);
  const [offeredDishId, setOfferedDishId] = useState("");
  const [loadingMyDishes, setLoadingMyDishes] = useState(false);

  const { data: dish, isLoading } = useQuery({
    queryKey: ["dish", id, userLocation?.lat, userLocation?.lng],
    queryFn: async () => {
      // Auth is the httpOnly cookie — no token header is sent.
      // The viewer point goes along when the device location is known, so
      // the API can return the real distance (distanceKm); without it the
      // server uses the signed-in user's saved profile coordinates, or
      // returns no distance at all — never a distance from a guessed place.
      const params = userLocation
        ? `?lat=${userLocation.lat}&lng=${userLocation.lng}`
        : "";
      const res = await fetch(`/api/dishes/${id}${params}`, { credentials: "same-origin" });
      if (!res.ok) throw new Error("Dish not found");
      return res.json();
    },
  });

  // Load the requester's own dishes so a direct swap can offer one in return.
  const loadMyDishes = async () => {
    if (!user) return;
    setLoadingMyDishes(true);
    try {
      const res = await fetch("/api/dishes?cookId=" + user.id, { credentials: "same-origin" });
      const data = await res.json();
      const list = data.dishes || data.data?.dishes || [];
      setMyDishes(list.filter((d: any) => d.status === "AVAILABLE" && d.isSwappable && d.id !== id));
    } catch {
      setMyDishes([]);
    } finally {
      setLoadingMyDishes(false);
    }
  };

  const handleRequestSwap = async () => {
    if (!user) { router.push("/login"); return; }
    if (swapType === "DIRECT" && !offeredDishId) { toast.error("Choose one of your dishes to offer in return"); return; }
    // Swap distance gate (screenshot audit, 30 Dec 2026): refuse up front
    // when the dish is more than 25 km from the viewer — the server
    // enforces the same gate, this is the immediate feedback. With no
    // viewer point the distance is unknown and the request goes through.
    if (distance !== null && distance > MAX_SWAP_DISTANCE_KM) {
      toast.error(`This dish is ${distance.toFixed(1)} km away — swaps are for nearby pickup (within ${MAX_SWAP_DISTANCE_KM} km)`);
      return;
    }
  setRequesting(true);
    try {
      const res = await fetch("/api/swaps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ dishId: id, type: swapType, message, ...(swapType === "DIRECT" ? { offeredDishId } : {}), ...(viewerLocation ? { requesterLat: viewerLocation.point.lat, requesterLng: viewerLocation.point.lng } : {}) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      toast.success("Swap requested! 🎉");
      setShowSwapModal(false);
      router.push("/swaps");
    } catch (err: any) {
      toast.error(err.message || "Failed to request swap");
    } finally {
      setRequesting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-stone-50 flex items-center justify-center">
        <div className="animate-float text-4xl">🍽️</div>
      </div>
    );
  }

  if (!dish) {
    return (
      <div className="min-h-screen bg-stone-50 flex items-center justify-center">
        <div className="text-center">
          <p className="text-stone-500">Dish not found</p>
          <Link href="/feed"><Button className="mt-4">Back to Feed</Button></Link>
        </div>
      </div>
    );
  }

  const dishImages = getDishImages(dish); const isOwnDish = user?.id === dish.cookId;
  const isAvailable = dish.status === "AVAILABLE";
  const canSwap = isAvailable && !isOwnDish;

  // P4: distance from the viewer — device location first, then the saved
  // profile area. The API already computed the real distance from the
  // dish's exact pin (distanceKm); the client-side computation from the
  // served (rounded) coordinates is only the fallback for payloads
  // without it. With no viewer point at all the distance is null and the
  // page says so — never a distance from a guessed place.
  const viewerLocation = resolveViewerLocation(userLocation, user, userLocationApproximate);
  const distance = dish.distanceKm ?? distanceFromViewer(viewerLocation?.point ?? null, dish.latitude, dish.longitude);

  return (
    <div className="min-h-screen bg-stone-50 pb-24">
      {/* Image hero */}
      <div className="relative h-64 bg-gradient-to-br from-green-50 to-emerald-100">
        {dish.image ? (
          <img src={dishImages[Math.min(selectedImage, dishImages.length - 1)] || dish.image} alt={`${dish.title} photo ${Math.min(selectedImage, dishImages.length - 1) + 1} of ${dishImages.length}`} className="w-full h-full object-cover" />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center">
            <span className="text-8xl">{CATEGORY_EMOJI[dish.category] || "🍽️"}</span>
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/40 to-transparent" />
        <button
          onClick={() => router.push("/feed")}
          aria-label="Back to Feed"
          className="absolute top-4 left-4 w-10 h-10 rounded-full bg-white/90 flex items-center justify-center shadow-md"
        >
          <ArrowLeft size={18} className="text-stone-700" />
        </button>
        <div className="absolute bottom-4 left-4">
          <span className={`text-xs font-bold px-3 py-1.5 rounded-full ${
            isAvailable ? "bg-green-100 text-green-700" : "bg-stone-100 text-stone-600"
          }`}>
            {dish.status.replace("_", " ")}
          </span>
        </div>
      </div>

      {dishImages.length > 1 && (<div className="flex gap-2 px-4 pt-2 max-w-lg mx-auto" aria-label="Dish photos">{dishImages.map((src, i) => (<button key={src + i} type="button" onClick={() => setSelectedImage(i)} aria-label={`View photo ${i + 1}`} aria-pressed={i === selectedImage} className={`relative h-16 w-16 overflow-hidden rounded-xl border-2 ${i === selectedImage ? "border-green-500" : "border-transparent"}`}><img src={src} alt={`${dish.title} photo ${i + 1}`} className="h-full w-full object-cover" /></button>))}</div>)} <div className="max-w-lg mx-auto px-4 pt-5 space-y-5">
        <Link href="/feed" className="inline-flex items-center gap-1 text-sm font-semibold text-stone-600 hover:text-emerald-700">
          <ArrowLeft size={16} />
          Back to Feed
        </Link>
        {/* Title + price */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="font-playfair font-bold text-2xl text-stone-900">{dish.title}</h1>
            <p className="text-stone-500 text-sm mt-1">{dish.description}</p>
          </div>
          <div className="text-right shrink-0">
            {dish.isFree ? (
              <span className="text-green-600 font-bold text-xl">Free 💚</span>
            ) : (
              <span className="text-green-600 font-bold text-xl">{dish.priceCredits} cr</span>
            )}
          </div>
        </div>

        {/* Meta */}
        <div className="grid grid-cols-2 gap-3">
          {[
            { icon: Clock, label: "Pickup", value: formatPickupDayLabel(dish.pickupFrom) + " " + formatPickupRange(dish.pickupFrom, dish.pickupTo) },
            { icon: MapPin, label: "Location", value: dish.address || dish.city },
            { icon: Users, label: "Servings", value: `${dish.servings} servings` },
            { icon: Star, label: "Category", value: `${CATEGORY_EMOJI[dish.category]} ${dish.category.replace("_", " ")}` },
          ].map(({ icon: Icon, label, value }) => (
            <div key={label} className="bg-white rounded-xl p-3 border border-stone-100">
              <div className="flex items-center gap-1.5 mb-1">
                <Icon size={13} className="text-green-600" />
                <span className="text-xs font-semibold text-stone-400">{label}</span>
              </div>
              <p className="text-sm font-bold text-stone-800 leading-tight">{value}</p>
            </div>
          ))}
        </div>

        {/* Distance (P4): only the distance is shown, never the exact address.
            With no viewer point the distance is unavailable — said plainly,
            with the source labelled when it is shown. */}
        {distance !== null ? (
          <div className="flex items-center gap-1.5 text-sm text-stone-600">
            <MapPin size={14} className="text-green-600" />
            <span className="font-semibold">{formatDistance(distance)}</span>
            {viewerLocation && (
              <span className="text-xs text-stone-400">({describeViewerLocationSource(viewerLocation.source)})</span>
            )}
          </div>
        ) : (
          <div className="flex items-center gap-1.5 text-sm text-stone-500">
            <MapPin size={14} className="text-stone-400" />
            <span>Distance unavailable — enable location to see how far this dish is.</span>
          </div>
        )}

        {/* Ingredients */}
        {dish.ingredients?.length > 0 && (
          <div className="bg-white rounded-2xl p-4 border border-stone-100">
            <h3 className="font-bold text-stone-700 mb-3 text-sm">🧄 Ingredients</h3>
            <div className="flex flex-wrap gap-2">
              {dish.ingredients.map((ing: string) => (
                <span key={ing} className="bg-green-50 text-green-700 text-xs font-semibold px-3 py-1.5 rounded-full">
                  {ing}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Cook profile */}
        <div className="bg-white rounded-2xl p-4 border border-stone-100 flex items-center gap-3">
          <div className="w-12 h-12 rounded-full bg-green-100 flex items-center justify-center text-green-700 font-bold text-lg shrink-0">
            {dish.cook?.name?.[0]?.toUpperCase()}
          </div>
          <div className="flex-1">
            <div className="flex items-center gap-1.5">
              <p className="font-bold text-stone-800">{dish.cook?.name}</p>
              {dish.cook?.isVerifiedCook && (
                <span className="text-xs bg-green-100 text-green-700 font-bold px-1.5 py-0.5 rounded-full">✓ Cook</span>
              )}
            </div>
            <p className="text-xs text-stone-400">{dish.cook?.totalSwaps || 0} swaps completed{dish.cookRatingCount > 0 && (<> · <span className="text-amber-500">★</span> {dish.cookRatingAverage?.toFixed(1)} ({dish.cookRatingCount} {dish.cookRatingCount === 1 ? "rating" : "ratings"})</>)}</p>
          </div>
        </div>

        {/* Pickup map */}
        {dish.latitude && dish.longitude && (
          <div>
            <p className="text-xs font-bold text-stone-500 uppercase tracking-wide mb-2">📍 Pickup Location</p>
            <DishMap
              markers={[{ id: dish.id, lat: dish.latitude, lng: dish.longitude, title: dish.title, category: dish.category, status: dish.status, cookName: dish.cook?.name ?? "", priceCredits: dish.priceCredits, isFree: dish.isFree }]}
              center={{ lat: dish.latitude, lng: dish.longitude }}
              zoom={15}
              height="200px"
            />
            <div className="mt-2">
              <ShareWhatsAppLocation
                latitude={dish.latitude}
                longitude={dish.longitude}
                title={dish.title}
                address={dish.address}
              />
            </div>
          </div>
        )}

        {/* Swap options + badges */}
        <div className="flex gap-2 flex-wrap">
          {dish.isSwappable && (
            <span className="flex items-center gap-1 bg-blue-50 text-blue-600 text-xs font-bold px-3 py-1.5 rounded-full">
              <Zap size={12} /> Swap Dish
            </span>
          )}
          {dish.isFree && (
            <span className="bg-green-50 text-green-600 text-xs font-bold px-3 py-1.5 rounded-full">💚 Free</span>
          )}
        </div>

        {/* CTA */}
        {canSwap && user && (
          <div className="space-y-3">
            {!showSwapModal ? (
              <Button fullWidth size="lg" onClick={() => { setShowSwapModal(true); loadMyDishes(); }}>
                🔄 Request Swap
              </Button>
            ) : (
              <div className="bg-white rounded-2xl p-5 border border-stone-100 space-y-4">
                <h3 className="font-bold text-stone-800">Request Swap</h3>

                {/* Swap type */}
                <div className="flex gap-2">
                  {[
                    { type: "CREDITS", label: `${dish.priceCredits} Credits`, show: !dish.isFree, disabled: false },
                    { type: "DIRECT", label: "Swap Dish", show: dish.isSwappable, disabled: !loadingMyDishes && myDishes.length === 0 },
                    { type: "FREE", label: "Free", show: dish.isFree, disabled: false },
                  ].filter((t) => t.show).map(({ type, label, disabled }) => (
                    <button
                      key={type}
                      aria-disabled={disabled}
              onClick={() => {
                if (disabled) {
                  // A greyed-out Direct Swap must still explain itself —
                  // a dead button with no feedback reads as broken.
                  if (type === "DIRECT") toast.error("Post a dish first to offer a direct swap.");
                  return;
                }
                setSwapType(type as any);
              }}
                      className={`flex-1 py-2 rounded-xl text-sm font-bold border transition-all ${
                        swapType === type
                          ? "border-green-500 bg-green-50 text-green-700"
                          : disabled
                    ? "border-stone-200 text-stone-300 cursor-not-allowed"
                    : "border-stone-200 text-stone-600"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <Input
                  placeholder="Add a message (optional)"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  leftIcon={<MessageSquare size={14} />}
                />

                {swapType === "DIRECT" && (
          <div className="space-y-1">
            <label className="text-xs font-bold text-stone-500">Your dish to offer in return</label>
            <select value={offeredDishId} onChange={(e) => setOfferedDishId(e.target.value)} className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm font-medium text-stone-700">
              <option value="">Choose one of your dishes…</option>
              {myDishes.map((d) => (
                <option key={d.id} value={d.id}>{d.title}</option>
              ))}
            </select>
            {loadingMyDishes ? (
              <p className="text-xs text-stone-400">Loading your dishes…</p>
            ) : myDishes.length === 0 ? (
              <p className="text-xs text-stone-400">Post a dish first to offer a direct swap.</p>
            ) : null}
          </div>
        )}
        {swapType === "CREDITS" && (
                  <p className="text-xs text-stone-400">
                    Your balance: <strong>{user?.credits || 0} credits</strong> → will deduct {dish.priceCredits} credits
                  </p>
                )}
                {distance !== null && distance > MAX_SWAP_DISTANCE_KM && (
                  <p className="text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                    This dish is {distance.toFixed(1)} km away — swaps are for nearby pickup (within {MAX_SWAP_DISTANCE_KM} km).
                  </p>
                )}

                <div className="flex gap-2">
                  <Button variant="secondary" onClick={() => setShowSwapModal(false)} fullWidth>
                    Cancel
                  </Button>
                  <Button onClick={handleRequestSwap} loading={requesting} fullWidth>
                    Confirm
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Public feed preview (B3): anonymous visitors see a sign-in prompt
            instead of the Request Swap action and its message to the cook. */}
        {canSwap && !user && (
          <div className="bg-white rounded-2xl p-5 border border-stone-100 space-y-3">
            <h3 className="font-bold text-stone-800">Sign in to request a swap</h3>
            <p className="text-sm text-stone-500">Sign in to request a swap or message {dish.cook?.name} about this dish.</p>
            <Button fullWidth size="lg" onClick={() => router.push("/login")}>
              Sign in
            </Button>
          </div>
        )}

        {isOwnDish && (
          <div className="bg-green-50 rounded-2xl p-4 text-center">
            <p className="text-sm font-semibold text-green-700">This is your dish</p>
            <Link href={`/dish/${id}/edit`}>
              <Button variant="outline" size="sm" className="mt-2">Edit Dish</Button>
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
