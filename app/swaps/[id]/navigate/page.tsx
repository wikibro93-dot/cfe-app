"use client";

import { useState, useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAppStore } from "@/store/appStore";
import { useTheme } from "next-themes";
import dynamic from "next/dynamic";
import { useRouter, useParams } from "next/navigation";
import toast from "react-hot-toast";
import { estimateDrivingEtaMinutes, fetchDrivingRoute, type DrivingRoute } from "@/lib/route";
import { haversineDistance } from "@/lib/geo";

// Dynamically import Leaflet map to avoid SSR issues
const NavigateMap = dynamic(() => import("@/app/swaps/[id]/navigate/NavigateMap"), {
  ssr: false,
  loading: () => (
    <div className="flex items-center justify-center h-screen bg-stone-100 dark:bg-stone-900">
      <div className="text-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-green-600 mx-auto mb-4" />
        <p className="text-stone-600 dark:text-stone-400">Loading map...</p>
      </div>
    </div>
  ),
});

export default function NavigatePage() {
  const { user } = useAppStore();
  const { theme } = useTheme();
  const router = useRouter();
  const params = useParams();
  const swapId = params.id as string;

  const [userLocation, setUserLocation] = useState<[number, number] | null>(null);
  const [heading, setHeading] = useState<number>(0);
  const [speed, setSpeed] = useState<number>(0);
  const [haversineDist, setHaversineDist] = useState<number>(0);
  const [route, setRoute] = useState<DrivingRoute | null>(null);
  const [hasArrived, setHasArrived] = useState<boolean>(false);
  const [isBroadcasting, setIsBroadcasting] = useState<boolean>(false);
  const broadcastIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const routeOriginRef = useRef<[number, number] | null>(null);
  const routeDishRef = useRef<string | null>(null);
  const routeFetchingRef = useRef(false);

  // Displayed distance/ETA: the OSRM road route when one has loaded, else
  // the straight-line distance with a driving estimate. The ETA never
  // falls back to a walking speed — a stationary phone has GPS speed 0,
  // and the old 15 km/h fallback turned a 521 km trip into 2087 min.
  const displayDistance = route?.distanceMeters ?? haversineDist;
  const displayEta = route
    ? route.durationSeconds / 60
    : estimateDrivingEtaMinutes(haversineDist, speed);

  // Fetch swap details
  const { data: swapData, isLoading } = useQuery({
    queryKey: ["swap", swapId],
    queryFn: async () => {
      // Auth is the httpOnly cookie — no token header is sent.
      const res = await fetch(`/api/swaps/${swapId}`, { credentials: "same-origin" });
      if (!res.ok) throw new Error("Failed to load swap");
      return res.json();
    },
    enabled: !!user && !!swapId,
  });

  const swap = swapData;

  // Calculate distance using Haversine formula
  const calculateDistance = (lat1: number, lng1: number, lat2: number, lng2: number): number => {
    const R = 6371e3; // Earth radius in meters
    const φ1 = (lat1 * Math.PI) / 180;
    const φ2 = (lat2 * Math.PI) / 180;
    const Δφ = ((lat2 - lat1) * Math.PI) / 180;
    const Δλ = ((lng2 - lng1) * Math.PI) / 180;

    const a =
      Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
      Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) * Math.sin(Δλ / 2);

    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return R * c; // Distance in meters
  };

  // Start GPS tracking
  useEffect(() => {
    if (!swap) return;

    const dishLocation: [number, number] = [swap.dish.latitude, swap.dish.longitude];

    // Watch position with high accuracy
    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        const { latitude, longitude, heading: gpsHeading, speed: gpsSpeed } = position.coords;
        const newLocation: [number, number] = [latitude, longitude];

        setUserLocation(newLocation);
        setHeading(gpsHeading || 0);
        setSpeed((gpsSpeed || 0) * 3.6); // Convert m/s to km/h

        // Calculate distance (straight-line; the road route from OSRM
        // overrides the display when it loads — see the route effect).
        const dist = calculateDistance(latitude, longitude, dishLocation[0], dishLocation[1]);
        setHaversineDist(dist);

        // Check arrival (30 meters threshold)
        if (dist < 30 && !hasArrived) {
          setHasArrived(true);
          toast.success("🎉 You have arrived!", {
            duration: 5000,
            style: {
              background: "#14532d",
              color: "#dcfce7",
            },
          });
        }
      },
      (error) => {
        console.error("Geolocation error:", error);
        toast.error("Unable to get your location. Please enable GPS.");
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0,
      }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [swap, hasArrived]);

  // Fetch the real driving route from OSRM (road geometry + duration) for
  // the map and the ETA. Refetched only when the dish changes or the user
  // has moved 200 m since the last fetch — not on every GPS tick. Any
  // failure leaves route null and the display falls back to the
  // straight-line distance with a driving estimate.
  useEffect(() => {
    if (!userLocation || !swap) return;
    const dishLoc: [number, number] = [swap.dish.latitude, swap.dish.longitude];
    const dishKey = `${dishLoc[0]},${dishLoc[1]}`;
    if (routeDishRef.current !== dishKey) {
      routeDishRef.current = dishKey;
      routeOriginRef.current = null;
      setRoute(null);
    }
    const origin = routeOriginRef.current;
    if (origin && route) {
      const movedM = haversineDistance(origin[0], origin[1], userLocation[0], userLocation[1]) * 1000;
      if (movedM < 200) return;
    }
    if (routeFetchingRef.current) return;
    routeFetchingRef.current = true;
    const originSnapshot: [number, number] = [userLocation[0], userLocation[1]];
    fetchDrivingRoute(
      { lat: userLocation[0], lng: userLocation[1] },
      { lat: dishLoc[0], lng: dishLoc[1] }
    )
      .then((r) => {
        if (r) {
          setRoute(r);
          routeOriginRef.current = originSnapshot;
        }
      })
      .finally(() => {
        routeFetchingRef.current = false;
      });
  }, [userLocation, swap, route]);

  // Broadcast location to cook every 4 seconds (REST POST — the cook polls
  // GET /api/swaps/[id]/location; Socket.IO live push was removed).
  useEffect(() => {
    if (!userLocation || !swap || swap.status !== "CONFIRMED") return;

    const broadcastLocation = async () => {
      try {
        await fetch(`/api/swaps/${swapId}/location`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          credentials: "same-origin",
          body: JSON.stringify({
            lat: userLocation[0],
            lng: userLocation[1],
          }),
        });
      } catch (error) {
        console.error("Failed to broadcast location:", error);
      }
    };

    // Broadcast immediately, then every 4 seconds
    broadcastLocation();
    broadcastIntervalRef.current = setInterval(broadcastLocation, 4000);
    setIsBroadcasting(true);

    return () => {
      if (broadcastIntervalRef.current) {
        clearInterval(broadcastIntervalRef.current);
      }
      setIsBroadcasting(false);
    };
  }, [userLocation, swap, swapId]);

  // Handle navigate to Google Maps
  const handleNavigate = () => {
    if (!userLocation || !swap) return;

    const dishLocation = [swap.dish.latitude, swap.dish.longitude];
    const url = `https://www.google.com/maps/dir/?api=1&origin=${userLocation[0]},${userLocation[1]}&destination=${dishLocation[0]},${dishLocation[1]}&travelmode=driving`;
    window.open(url, "_blank");
  };

  // Handle confirm pickup
  const handleConfirmPickup = async () => {
    try {
      const res = await fetch(`/api/swaps/${swapId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "same-origin",
        body: JSON.stringify({ action: "pickup" }),
      });

      if (!res.ok) throw new Error("Failed to confirm pickup");

      toast.success("🎉 Pickup confirmed! Credits transferred.");
      router.push("/swaps");
    } catch (error: any) {
      toast.error(error.message || "Failed to confirm pickup");
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-screen bg-stone-100 dark:bg-stone-900">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-green-600 mx-auto mb-4" />
          <p className="text-stone-600 dark:text-stone-400">Loading swap details...</p>
        </div>
      </div>
    );
  }

  if (!swap) {
    return (
      <div className="flex items-center justify-center h-screen bg-stone-100 dark:bg-stone-900">
        <div className="text-center px-4">
          <div className="text-5xl mb-4">❌</div>
          <h3 className="font-bold text-stone-900 dark:text-stone-100 mb-2">Swap not found</h3>
          <button
            onClick={() => router.push("/swaps")}
            className="px-4 py-2 bg-green-600 text-white rounded-lg"
          >
            Back to Swaps
          </button>
        </div>
      </div>
    );
  }

  const dishLocation: [number, number] = [swap.dish.latitude, swap.dish.longitude];

  return (
    <div className="h-screen flex flex-col bg-stone-100 dark:bg-stone-900">
      {/* Map container */}
      <div className="flex-1 relative">
        {userLocation ? (
          <NavigateMap
            userLocation={userLocation}
            dishLocation={dishLocation}
            heading={heading}
            hasArrived={hasArrived}
            theme={theme}
            routeGeometry={route?.geometry ?? null}
          />
        ) : (
          <div className="flex items-center justify-center h-full bg-stone-200 dark:bg-stone-800">
            <div className="text-center">
              <div className="animate-pulse text-5xl mb-4">📍</div>
              <p className="text-stone-600 dark:text-stone-400">Getting your location...</p>
            </div>
          </div>
        )}

        {/* Back button */}
        <button
          onClick={() => router.back()}
          className="absolute top-4 left-4 z-1000 bg-white dark:bg-stone-800 p-2 rounded-full shadow-lg hover:bg-stone-50 dark:hover:bg-stone-700 transition-colors"
        >
          <svg className="w-6 h-6 text-stone-700 dark:text-stone-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </svg>
        </button>

        {/* Broadcasting indicator */}
        {isBroadcasting && (
          <div className="absolute top-4 right-4 z-1000 bg-green-600 text-white px-3 py-1 rounded-full text-sm font-medium flex items-center gap-2 shadow-lg">
            <div className="w-2 h-2 bg-white rounded-full animate-pulse" />
            Live tracking
          </div>
        )}
      </div>

      {/* Bottom info panel */}
      <div className="bg-white dark:bg-stone-800 shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.1)] p-4 space-y-4">
        {/* Dish info */}
        <div className="flex items-start gap-3">
          <div className="w-16 h-16 rounded-xl bg-green-50 dark:bg-green-900/20 flex items-center justify-center text-3xl shrink-0 overflow-hidden">
            {swap.dish.image ? (
              <img src={swap.dish.image} alt="" className="w-full h-full object-cover" />
            ) : "🍽️"}
          </div>
          <div className="flex-1 min-w-0">
            <h3 className="font-bold text-stone-900 dark:text-stone-100 text-lg leading-tight">{swap.dish.title}</h3>
            <p className="text-sm text-stone-600 dark:text-stone-400 mt-1">
              From <strong>{swap.cook.name}</strong>
            </p>
            <div className="flex items-center gap-2 mt-2">
              <span className="text-xs bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 px-2 py-1 rounded-full font-medium">
                {swap.type}
              </span>
              {swap.creditAmount > 0 && (
                <span className="text-xs text-green-600 dark:text-green-400 font-semibold">
                  {swap.creditAmount} credits
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Distance and ETA */}
        <div className="grid grid-cols-2 gap-3">
          <div className="bg-stone-50 dark:bg-stone-700/50 rounded-xl p-3 text-center">
            <div className="text-2xl font-bold text-stone-900 dark:text-stone-100">
              {displayDistance < 1000 ? `${Math.round(displayDistance)}m` : `${(displayDistance / 1000).toFixed(1)}km`}
            </div>
            <div className="text-xs text-stone-500 dark:text-stone-400 mt-1">Distance</div>
          </div>
          <div className="bg-stone-50 dark:bg-stone-700/50 rounded-xl p-3 text-center">
            <div className="text-2xl font-bold text-stone-900 dark:text-stone-100">
              {displayEta < 1 ? "< 1 min" : `${Math.round(displayEta)} min`}
            </div>
            <div className="text-xs text-stone-500 dark:text-stone-400 mt-1">ETA</div>
          </div>
        </div>

        {/* Action buttons — no Call button: the app promises "The app
            shares no phone numbers", so no tel: link to the other party's
            number. Contact routes are in-app chat and the user-chosen
            WhatsApp share. */}
        <div className="flex gap-3">
          <button
            onClick={handleNavigate}
            disabled={!userLocation}
            className={`flex-1 py-3 rounded-xl font-semibold flex items-center justify-center gap-2 transition-colors ${
              userLocation
                ? "bg-blue-600 text-white hover:bg-blue-700"
                : "bg-stone-300 dark:bg-stone-600 text-stone-500 cursor-not-allowed"
            }`}
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 7m0 13V7" />
            </svg>
            Navigate
          </button>
          {hasArrived && (
            <button
              onClick={handleConfirmPickup}
              className="flex-1 bg-green-600 text-white py-3 rounded-xl font-semibold hover:bg-green-700 transition-colors flex items-center justify-center gap-2 animate-pulse"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
              Confirm Pickup
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
