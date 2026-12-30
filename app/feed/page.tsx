"use client";

import { useState, useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { MapPin, Navigation, Map, Grid3X3 } from "lucide-react";
import { useAppStore } from "@/store/appStore";
import { DishCard, DishCardSkeleton } from "@/components/dishes/DishCard";
import { Header } from "@/components/layout/Header";
import { Button } from "@/components/ui/Button";
import { AdvancedSearch, type SearchFilters } from "@/components/ui/AdvancedSearch";
import dynamic from "next/dynamic";
import toast from "react-hot-toast";
import { useRouter } from "next/navigation";
import { getFeedEmptyState } from "@/lib/public-feed";

// Lazy-load map to avoid SSR issues
const DishMap = dynamic(
  () => import("@/components/map/DishMap").then((m) => m.DishMap),
  { ssr: false, loading: () => <div className="h-72 animate-shimmer rounded-2xl" /> }
);

const DEFAULT_FILTERS: SearchFilters = {
  search: "",
  category: "ALL",
  minCredits: "",
  maxCredits: "",
  isFree: false,
  isSwappable: false,
  sortBy: "recent",
  radius: 5,
};

async function fetchDishes(params: URLSearchParams) {
  const res = await fetch(`/api/dishes?${params}`);
  if (!res.ok) throw new Error("Failed to load dishes");
  return res.json();
}

async function fetchDishesByBounds(bounds: { north: number; south: number; east: number; west: number }) {
  const params = new URLSearchParams({
    north: bounds.north.toString(),
    south: bounds.south.toString(),
    east: bounds.east.toString(),
    west: bounds.west.toString(),
  });

  const res = await fetch(`/api/dishes/bounds?${params}`);
  if (!res.ok) throw new Error("Failed to load dishes in bounds");
  return res.json();
}

export default function FeedPage() {
  const { user, userLocation, setUserLocation, radius, setRadius } = useAppStore();
  const [filters, setFilters] = useState<SearchFilters>(DEFAULT_FILTERS);
  const [viewMode, setViewMode] = useState<"grid" | "map">("grid");
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [mapMarkers, setMapMarkers] = useState<any[]>([]);
  const [isMapLoading, setIsMapLoading] = useState(false);
  const router = useRouter();

  // Grid view: use radius-based API
  const queryParams = new URLSearchParams({
    // The radius is always sent: without a device location the server
    // filters around the fallback viewer point (profile/city/Lahore
    // centre — the same point distances are shown from), so the slider
    // works even when no location is granted. lat/lng are only sent
    // with a granted device location.
    radius: filters.radius.toString(),
    ...(userLocation ? {
      lat: userLocation.lat.toString(),
      lng: userLocation.lng.toString(),
    } : {}),
    ...(filters.category !== "ALL" ? { category: filters.category } : {}),
    ...(filters.search ? { search: filters.search } : {}),
    ...(filters.isFree ? { isFree: "true" } : {}),
    ...(filters.isSwappable ? { isSwappable: "true" } : {}),
    ...(filters.minCredits ? { minCredits: filters.minCredits } : {}),
    ...(filters.maxCredits ? { maxCredits: filters.maxCredits } : {}),
    sortBy: filters.sortBy,
  });

  const { data, isLoading } = useQuery({
    queryKey: ["dishes", queryParams.toString()],
    queryFn: () => fetchDishes(queryParams),
    staleTime: 30000,
    enabled: viewMode === "grid", // Only fetch grid data when in grid view
  });

  // "Enable location" must always give visible feedback: the old error
  // callback only stopped the spinner, so a denied or timed-out request
  // silently did nothing. It also had no timeout, so it could hang forever.
  const handleLocate = useCallback(() => {
    if (!navigator.geolocation) { toast.error("Geolocation not supported"); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setLocating(false);
        setLocationError(null);
        toast.success("Location updated!");
      },
      (err) => {
        setLocating(false);
        const reason =
          err.code === 1
            ? "Location permission denied"
            : err.code === 3
              ? "Location request timed out"
              : "Couldn't get your location";
        const message = `${reason} — distances are shown from your saved area instead.`;
        setLocationError(message);
        toast.error(message);
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }
    );
  }, [setUserLocation]);

  // Location is requested only on demand ("Near me" / handleLocate), never on page load.

  const handleFiltersChange = (f: SearchFilters) => {
    setFilters(f);
    setRadius(f.radius);
  };

  // Map view: fetch dishes by bounds
  const handleBoundsChange = useCallback(async (bounds: { north: number; south: number; east: number; west: number }) => {
    try {
      setIsMapLoading(true);
      const data = await fetchDishesByBounds(bounds);
      const markers = data.dishes?.map((d: any) => ({
        id: d.id,
        lat: d.latitude,
        lng: d.longitude,
        title: d.title,
        category: d.category,
        status: d.status,
        cookName: d.cook?.name ?? "",
        priceCredits: d.priceCredits,
        isFree: d.isFree,
        image: d.image,
      })) || [];
      setMapMarkers(markers);
    } catch (error) {
      console.error("Error fetching dishes by bounds:", error);
      toast.error("Failed to load dishes");
    } finally {
      setIsMapLoading(false);
    }
  }, []);

  const dishes = data?.dishes || [];
  const total = data?.pagination?.total || dishes.length;

  // Public feed preview (B3): tell "no dishes match your filters" apart
  // from "there are no dishes at all yet".
  const hasActiveFilters = JSON.stringify(filters) !== JSON.stringify(DEFAULT_FILTERS);
  const emptyState = getFeedEmptyState({ totalAvailable: total, hasActiveFilters });

  return (
    <div>
      <Header
        title="Nearby Dishes"
        showLocation
        rightAction={
          <div className="flex items-center gap-1">
            <button
              onClick={() => setViewMode(viewMode === "grid" ? "map" : "grid")}
              className="p-2 rounded-xl hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
              title={viewMode === "grid" ? "Map view" : "Grid view"}
            >
              {viewMode === "grid"
                ? <Map size={18} className="text-stone-500" />
                : <Grid3X3 size={18} className="text-stone-500" />
              }
            </button>
            <button
              onClick={handleLocate}
              disabled={locating}
              className="p-2 rounded-xl hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
            >
              <Navigation size={18} className={locating ? "animate-spin text-green-600" : "text-stone-500"} />
            </button>
          </div>
        }
      />

      <div className="px-4 pt-4 space-y-3 sticky top-16 z-30 bg-stone-50/90 dark:bg-stone-950/90 backdrop-blur pb-3">
        <AdvancedSearch
          filters={filters}
          onChange={handleFiltersChange}
          resultCount={total}
        />
      </div>

      <div className="px-4 pt-2">
        {/* Public feed preview (B3): guests can browse the feed, but swaps
            and posting a dish need sign-in. */}
        {!user && (
          <div className="mb-4 bg-green-50 border border-green-200 rounded-2xl p-4 flex items-center gap-3">
            <span className="text-2xl">👋</span>
            <div className="flex-1">
              <p className="text-sm font-semibold text-green-800">Browsing as a guest</p>
              <p className="text-xs text-green-600">Sign in to request swaps and post dishes.</p>
            </div>
            <Button size="sm" onClick={() => router.push("/login")}>Sign in</Button>
          </div>
        )}

        {!userLocation && (
          <div className="mb-4 bg-amber-50 dark:bg-amber-950 border border-amber-200 dark:border-amber-800 rounded-2xl p-4 flex items-center gap-3">
            <MapPin className="text-amber-500 shrink-0" size={20} />
            <div className="flex-1">
              <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">Enable location</p>
              <p className="text-xs text-amber-600 dark:text-amber-400">See dishes near you</p>
              {locationError && (
                <p className="text-xs font-medium text-amber-700 dark:text-amber-300" role="alert">
                  {locationError}
                </p>
              )}
            </div>
            <Button size="sm" onClick={handleLocate} loading={locating}>Enable</Button>
          </div>
        )}

        {/* Map view */}
        {viewMode === "map" && (
          <div className="mb-4">
            <DishMap
              markers={mapMarkers}
              userLocation={userLocation ?? undefined}
              height="380px"
              onMarkerClick={(id) => router.push(`/dish/${id}`)}
              dynamicMode={true}
              onBoundsChange={handleBoundsChange}
            />
          </div>
        )}

        {/* Grid view */}
        {viewMode === "grid" && (
          isLoading ? (
            <div className="grid grid-cols-2 gap-3">
              {Array.from({ length: 6 }).map((_, i) => <DishCardSkeleton key={i} />)}
            </div>
          ) : dishes.length === 0 ? (
            emptyState === "no-results" ? (
              <div className="text-center py-16">
                <div className="text-5xl mb-4 animate-float">🔍</div>
                <h3 className="font-bold text-stone-700 dark:text-stone-300 mb-1">No dishes match your filters</h3>
                <p className="text-sm text-stone-400">Try adjusting your filters or radius</p>
                <Button className="mt-4" onClick={() => handleFiltersChange(DEFAULT_FILTERS)}>Clear filters</Button>
              </div>
            ) : (
              <div className="text-center py-16">
                <div className="text-5xl mb-4 animate-float">🍽️</div>
                <h3 className="font-bold text-stone-700 dark:text-stone-300 mb-1">No dishes yet</h3>
                <p className="text-sm text-stone-400">Be the first to share a dish with the community.</p>
                <Button className="mt-4" onClick={() => router.push(user ? "/post" : "/login")}>Post the first dish</Button>
                {!user && (
                  <p className="text-sm text-stone-400 mt-3">
                    <button className="font-bold text-green-700 underline" onClick={() => router.push("/login")}>Sign in</button>{" "}
                    to post a dish and request swaps.
                  </p>
                )}
              </div>
            )
          ) : (
            <>
              <p className="text-xs text-stone-400 font-semibold mb-3">{total + " dishes found"}</p>
              <div className="grid grid-cols-2 gap-3">
                {dishes.map((dish: any, i: number) => (
                  <div key={dish.id} style={{ animationDelay: `${i * 40}ms` }} className="animate-fade-in-up">
                    <DishCard dish={dish} />
                  </div>
                ))}
              </div>
            </>
          )
        )}
      </div>
    </div>
  );
}
