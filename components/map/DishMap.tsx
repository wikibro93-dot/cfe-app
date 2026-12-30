"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { MapPin, Navigation } from "lucide-react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { fixLeafletIcons } from "./leafletSetup";
import {
  haversineDistance,
  geocodeAddress,
  reverseGeocodeAddress,
  requestLiveLocation,
  LIVE_LOCATION_ERROR_MESSAGE,
} from "@/lib/geo";

// Dynamic import to avoid SSR issues with Leaflet
let leafletLoaded = false;

interface MapMarker {
  id: string;
  lat: number;
  lng: number;
  title: string;
  category: string;
  status: string;
  cookName: string;
  priceCredits: number;
  isFree: boolean;
  image?: string;
}

interface DishMapProps {
  markers: MapMarker[];
  center?: { lat: number; lng: number };
  zoom?: number;
  height?: string;
  onMarkerClick?: (id: string) => void;
  userLocation?: { lat: number; lng: number };
  className?: string;
  dynamicMode?: boolean;
  onBoundsChange?: (bounds: { north: number; south: number; east: number; west: number }) => void;
}

const CATEGORY_EMOJI: Record<string, string> = {
  MAIN_COURSE: "🍛", APPETIZER: "🥗", DESSERT: "🍰",
  BREAKFAST: "🍳", SNACK: "🍿", BEVERAGE: "☕",
  BAKED_GOODS: "🥐", SOUP: "🍲", SALAD: "🥙", OTHER: "🍽️",
};

const STATUS_BORDER: Record<string, string> = {
  AVAILABLE: "#16a34a",
  RESERVED: "#d97706",
  PICKED_UP: "#2563eb",
  COMPLETED: "#78716c",
};

const TILE_LAYERS = {
  street: {
    name: "Street",
    url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution: '&copy; OpenStreetMap contributors',
  },
  terrain: {
    name: "Terrain",
    url: "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png",
    attribution: '&copy; OpenStreetMap contributors &copy; OpenTopoMap',
  },
};
// NOTE: CARTO basemaps (basemaps.cartocdn.com) were removed — they now return
// an "API KEY REQUIRED" placeholder for keyless requests. Street (OSM) and
// Terrain (OpenTopoMap) need no key.

// Simple debounce function
function debounce<T extends (...args: any[]) => any>(
  func: T,
  wait: number
): (...args: Parameters<T>) => void {
  let timeout: NodeJS.Timeout | null = null;
  
  return function executedFunction(...args: Parameters<T>) {
    const later = () => {
      timeout = null;
      func(...args);
    };
    
    if (timeout) clearTimeout(timeout);
    timeout = setTimeout(later, wait);
  };
}

export function DishMap({
  markers,
  center,
  zoom = 14,
  height = "300px",
  onMarkerClick,
  userLocation,
  className = "",
  dynamicMode = false,
  onBoundsChange,
}: DishMapProps) {
  const mapRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<any>(null);
  const markersRef = useRef<any[]>([]);
  const userMarkerRef = useRef<any>(null);
  const tileLayersRef = useRef<any>({});
  const [currentTileLayer, setCurrentTileLayer] = useState<keyof typeof TILE_LAYERS>("street");
  const [visibleCount, setVisibleCount] = useState(0);
  const [isLoading, setIsLoading] = useState(false);

  // Debounced bounds change handler
  const debouncedBoundsChange = useCallback(
    debounce((bounds: { north: number; south: number; east: number; west: number }) => {
      if (onBoundsChange) {
        onBoundsChange(bounds);
        setIsLoading(true);
      }
    }, 350),
    [onBoundsChange]
  );

  useEffect(() => {
    if (!mapRef.current || typeof window === "undefined") return;

    // Fix leaflet default icon paths in Next.js (local files — cdnjs is
    // blocked by the app's Content-Security-Policy).
    if (!leafletLoaded) {
      fixLeafletIcons();
      leafletLoaded = true;
    }

      // Destroy previous map instance if exists
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }

      // No hard-coded city default: with no centre and no device location
      // the map opens on a world view, not on any one city.
      const mapCenter = center ?? userLocation ?? { lat: 20, lng: 0 };
      const initialZoom = center || userLocation ? zoom : 2;

      const map = L.map(mapRef.current!, {
        center: [mapCenter.lat, mapCenter.lng],
        zoom: initialZoom,
        zoomControl: true,
        attributionControl: true,
      });

      // Add tile layers
      Object.entries(TILE_LAYERS).forEach(([key, layer]) => {
        const tileLayer = L.tileLayer(layer.url, {
          attribution: layer.attribution,
          maxZoom: 19,
          keepBuffer: 4, // Pre-load tiles outside viewport
        });
        tileLayersRef.current[key as keyof typeof TILE_LAYERS] = tileLayer;
        
        if (key === currentTileLayer) {
          tileLayer.addTo(map);
        }
      });

      // User location marker with animated pulse
      if (userLocation) {
        const userIcon = L.divIcon({
          html: `
            <div style="
              position: relative;
              width: 20px;
              height: 20px;
            ">
              <div style="
                position: absolute;
                top: 50%;
                left: 50%;
                transform: translate(-50%, -50%);
                width: 14px;
                height: 14px;
                background: #16a34a;
                border: 3px solid white;
                border-radius: 50%;
                box-shadow: 0 2px 6px rgba(0,0,0,0.3);
                z-index: 2;
              "></div>
              <div style="
                position: absolute;
                top: 50%;
                left: 50%;
                transform: translate(-50%, -50%);
                width: 20px;
                height: 20px;
                background: rgba(22, 163, 74, 0.3);
                border-radius: 50%;
                animation: pulse 2s ease-out infinite;
                z-index: 1;
              "></div>
              <style>
                @keyframes pulse {
                  0% { transform: translate(-50%, -50%) scale(1); opacity: 1; }
                  100% { transform: translate(-50%, -50%) scale(2); opacity: 0; }
                }
              </style>
            </div>
          `,
          className: "",
          iconSize: [20, 20],
          iconAnchor: [10, 10],
        });
        
        userMarkerRef.current = L.marker([userLocation.lat, userLocation.lng], { icon: userIcon })
          .addTo(map)
          .bindTooltip("You are here", { permanent: false, direction: "top" });
      }

      // Dynamic mode: fetch dishes on bounds change
      if (dynamicMode && onBoundsChange) {
        const handleBoundsChange = () => {
          const bounds = map.getBounds();
          debouncedBoundsChange({
            north: bounds.getNorth(),
            south: bounds.getSouth(),
            east: bounds.getEast(),
            west: bounds.getWest(),
          });
        };

        map.on('moveend', handleBoundsChange);
        map.on('zoomend', handleBoundsChange);
        
        // Initial fetch
        handleBoundsChange();
      }

      mapInstanceRef.current = map;
    
    return () => {
      mapInstanceRef.current?.remove();
      mapInstanceRef.current = null;
      userMarkerRef.current = null;
    };
  }, [center?.lat, center?.lng, userLocation?.lat, userLocation?.lng, dynamicMode, onBoundsChange, debouncedBoundsChange]);

  // Update markers when they change
  useEffect(() => {
    if (!mapInstanceRef.current) return;

    const map = mapInstanceRef.current;
    
    // Clear existing markers
    markersRef.current.forEach(marker => marker.remove());
    markersRef.current = [];

    // Create new markers
    markersRef.current = markers.map((m) => {
      const borderColor = STATUS_BORDER[m.status] ?? "#78716c";
      const emoji = CATEGORY_EMOJI[m.category] ?? "🍽️";
      const price = m.isFree ? "Free" : `${m.priceCredits}cr`;

      const icon = L.divIcon({
        html: `
          <div style="
            background: white;
            border: 3px solid ${borderColor};
            border-radius: 12px;
            padding: 4px 6px;
            display: flex;
            align-items: center;
            gap: 3px;
            box-shadow: 0 2px 8px rgba(0,0,0,0.15);
            white-space: nowrap;
            font-family: sans-serif;
            font-size: 11px;
            font-weight: 700;
            cursor: pointer;
            transition: transform 0.2s ease;
          " onmouseover="this.style.transform='scale(1.1)'" onmouseout="this.style.transform='scale(1)'">
            <span style="font-size: 14px">${emoji}</span>
            <span style="color: #1c1917">${price}</span>
          </div>
        `,
        className: "",
        iconAnchor: [20, 16],
      });

      const marker = L.marker([m.lat, m.lng], { icon })
        .addTo(map)
        .bindPopup(`
          <div style="min-width: 180px; font-family: sans-serif;">
            <p style="font-weight: 700; font-size: 14px; margin: 0 0 4px;">${m.title}</p>
            <p style="font-size: 12px; color: #78716c; margin: 0 0 8px;">by ${m.cookName}</p>
            <div style="display: flex; gap: 6px; align-items: center; margin-bottom: 8px;">
              <span style="
                background: ${borderColor}22;
                color: ${borderColor};
                font-size: 10px;
                font-weight: 700;
                padding: 2px 8px;
                border-radius: 99px;
              ">${m.status.replace("_", " ")}</span>
              <span style="font-size: 12px; font-weight: 700; color: #16a34a;">
                ${m.isFree ? "💚 Free" : `${m.priceCredits} credits`}
              </span>
            </div>
            <button 
              onclick="window.location.href='/dish/${m.id}'"
              style="
                width: 100%;
                background: #16a34a;
                color: white;
                border: none;
                padding: 10px 14px;
                border-radius: 8px;
                font-weight: 600;
                font-size: 13px;
                cursor: pointer;
                transition: background 0.2s ease;
                display: flex;
                align-items: center;
                justify-content: center;
                gap: 6px;
              "
              onmouseover="this.style.background='#15803d'"
              onmouseout="this.style.background='#16a34a'"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 2L2 7l10 5v10l10-5z"/>
                <path d="M12 22v-6"/>
              </svg>
              View Dish Location
            </button>
          </div>
        `);

      if (onMarkerClick) {
        marker.on("click", () => onMarkerClick(m.id));
      }

      return marker;
    });

    setVisibleCount(markers.length);
    setIsLoading(false);
  }, [markers, onMarkerClick]);

  // Switch tile layer
  const switchTileLayer = (layerKey: keyof typeof TILE_LAYERS) => {
    if (!mapInstanceRef.current) return;
    
    const map = mapInstanceRef.current;
    
    // Remove current layer
    const currentLayer = tileLayersRef.current[currentTileLayer];
    if (currentLayer) {
      map.removeLayer(currentLayer);
    }
    
    // Add new layer
    const newLayer = tileLayersRef.current[layerKey];
    if (newLayer) {
      newLayer.addTo(map);
    }
    
    setCurrentTileLayer(layerKey);
  };

  return (
    <div className={`relative overflow-hidden rounded-2xl border border-stone-100 ${className}`} style={{ height }}>
      <div ref={mapRef} style={{ height: "100%", width: "100%" }} />

      {/* Tile layer switcher */}
      <div className="absolute bottom-4 right-4 flex flex-col gap-2 z-1000">
        <div className="bg-white rounded-lg shadow-lg border border-stone-200 p-1">
          <button
            onClick={() => switchTileLayer("street")}
            className={`px-3 py-2 text-xs font-semibold rounded transition-colors ${
              currentTileLayer === "street" 
                ? "bg-green-600 text-white" 
                : "text-stone-600 hover:bg-stone-100"
            }`}
            title="Street (OSM)"
          >
            Street
          </button>
          <button
            onClick={() => switchTileLayer("terrain")}
            className={`px-3 py-2 text-xs font-semibold rounded transition-colors ${
              currentTileLayer === "terrain" 
                ? "bg-green-600 text-white" 
                : "text-stone-600 hover:bg-stone-100"
            }`}
            title="Terrain"
          >
            Terrain
          </button>
        </div>
      </div>
      
      {/* Dish count indicator */}
      {dynamicMode && (
        <div className="absolute top-4 left-4 bg-white/95 backdrop-blur-sm rounded-lg shadow-lg border border-stone-200 px-3 py-2 z-1000">
          <div className="flex items-center gap-2">
            <MapPin size={16} className="text-green-600" />
            <span className="text-sm font-semibold text-stone-700">
              {visibleCount} dish{visibleCount !== 1 ? "es" : ""} in this area
            </span>
          </div>
        </div>
      )}
      
      {/* Loading indicator */}
      {isLoading && (
        <div className="absolute top-4 right-4 bg-white/95 backdrop-blur-sm rounded-lg shadow-lg border border-stone-200 px-3 py-2 z-1000">
          <div className="flex items-center gap-2">
            <div className="w-4 h-4 border-2 border-green-600 border-t-transparent rounded-full animate-spin" />
            <span className="text-sm font-medium text-stone-600">Loading...</span>
          </div>
        </div>
      )}
      
      {/* Empty state */}
      {markers.length === 0 && !isLoading && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div className="text-center">
            <MapPin size={28} className="text-stone-300 mx-auto mb-1" />
      <p className="text-xs text-stone-400 font-medium">No dishes on map</p>
          </div>
        </div>
      )}
    </div>
  );
}

// Pickup pin icon: a plain HTML pin (divIcon), NOT Leaflet's default image
// icon. The default icon needs a working iconUrl, and the bundled PNG import
// resolves to undefined in the Turbopack production build, which makes
// L.marker().addTo(map) throw "iconUrl not set" and silently kills every tap.
// divIcon needs no image at all, matching the rest of the app (DishMap,
// TrackMap, NavigateMap all use divIcon).
function createPickupIcon(): L.DivIcon {
  return L.divIcon({
    html: `<div style="background:#16a34a;color:#fff;border:2px solid #fff;border-radius:9999px;width:32px;height:32px;display:flex;align-items:center;justify-content:center;font-size:18px;box-shadow:0 2px 8px rgba(0,0,0,0.3);">📍</div>`,
    className: "",
    iconSize: [32, 32],
    iconAnchor: [16, 32],
  });
}

// Pickup location picker for post/edit forms
export function LocationPicker({
  value,
  onChange,
  height = "220px",
  address,
  onReverseGeocodedAddress,
}: {
  value: { lat: number; lng: number } | null;
  onChange: (loc: { lat: number; lng: number }) => void;
  height?: string;
  address?: string;
  onReverseGeocodedAddress?: (address: string) => void;
}) {
  const mapRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<any>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const [geocoded, setGeocoded] = useState<{ lat: number; lng: number; label: string } | null>(null);
  const [pinFarFromAddress, setPinFarFromAddress] = useState<number | null>(null);
  const [geoHint, setGeoHint] = useState<string | null>(null);
  const [liveLocating, setLiveLocating] = useState(false);
  const [liveLocationError, setLiveLocationError] = useState<string | null>(null);
  // True when the live-location pin came from the low-accuracy retry:
  // the pin is approximate, so the cook is told to drag it if it is off.
  const [liveLocationApproximate, setLiveLocationApproximate] = useState(false);
  const geocodeRequestRef = useRef(0);

  // Centre the map on the typed address. A full house/street address rarely
  // resolves as a whole, so geocodeAddress() retries with progressively
  // shorter suffixes (e.g. "Gulberg III, Lahore" for
  // "TEST - Street 1, Gulberg III, Lahore"). When nothing resolves, say so
  // clearly instead of silently staying on a default centre — the pin
  // can still be placed by tapping the map.
  useEffect(() => {
    const query = (address ?? "").trim();
    if (query.length < 4) {
      setGeocoded(null);
      setGeoHint(null);
      return;
    }
    const requestId = ++geocodeRequestRef.current;
    setGeoHint("Looking up the address on the map…");
    const handle = setTimeout(() => {
      geocodeAddress(query)
        .then((result) => {
          if (requestId !== geocodeRequestRef.current) return;
          if (!result) {
            setGeocoded(null);
            setGeoHint(`Couldn't find "${query}" on the map — tap the map to place the pin.`);
            return;
          }
          setGeocoded({ lat: result.latitude, lng: result.longitude, label: result.displayName ?? query });
          if (result.matchedQuery && result.matchedQuery !== query) {
            setGeoHint(`Map centred on "${result.matchedQuery}" — the closest match for your address. Tap the map to place the pin.`);
          } else {
            setGeoHint(null);
          }
          mapInstanceRef.current?.setView([result.latitude, result.longitude], 15);
        })
        .catch(() => {
          if (requestId !== geocodeRequestRef.current) return;
          setGeocoded(null);
          setGeoHint(`Couldn't find "${query}" on the map — tap the map to place the pin.`);
        });
    }, 700);
    return () => clearTimeout(handle);
  }, [address]);

  // B3: warn when the pin is far from the typed address.
  useEffect(() => {
    if (!geocoded || !value) {
      setPinFarFromAddress(null);
      return;
    }
    const km = haversineDistance(geocoded.lat, geocoded.lng, value.lat, value.lng);
    setPinFarFromAddress(km > 5 ? km : null);
  }, [geocoded, value]);

  // Live location: requested only from the cook's explicit tap on the
  // "Use my live location" button below — never on page load. Centres the
  // map on the device position, drops the pin there, and fills the address
  // from reverse-geocoding (the parent only accepts it when its address
  // field is still empty, so typed text is never overwritten).
  const handleUseLiveLocation = async () => {
    setLiveLocating(true);
    setLiveLocationError(null);
    setLiveLocationApproximate(false);
    try {
      const loc = await requestLiveLocation();
      setLiveLocationApproximate(loc.approximate);
      onChange({ lat: loc.latitude, lng: loc.longitude });
      mapInstanceRef.current?.setView([loc.latitude, loc.longitude], 15);
      const label = await reverseGeocodeAddress(loc.latitude, loc.longitude);
      if (label) onReverseGeocodedAddress?.(label);
    } catch (err) {
      setLiveLocationError(err instanceof Error ? err.message : LIVE_LOCATION_ERROR_MESSAGE);
    } finally {
      setLiveLocating(false);
    }
  };

  useEffect(() => {
    if (!mapRef.current || typeof window === "undefined") return;

    if (mapInstanceRef.current) return;

    // Default markers need the same local icon fix (see leafletSetup).
    fixLeafletIcons();

    // No hard-coded city default: with no pin yet the picker opens on a
    // world view, not on any one city. The pin is placed by tapping the
    // map, by the typed address lookup, or by "Use my live location".
    const initialCenter = value ?? { lat: 20, lng: 0 };

    const map = L.map(mapRef.current!, {
      center: [initialCenter.lat, initialCenter.lng],
      zoom: value ? 15 : 2,
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
      keepBuffer: 4,
    }).addTo(map);

    const addMarker = (lat: number, lng: number) => {
      const marker = L.marker([lat, lng], { draggable: true, icon: createPickupIcon() }).addTo(map);
      marker.on("dragend", () => {
        const pos = marker.getLatLng();
        onChange({ lat: pos.lat, lng: pos.lng });
      });
      markerRef.current = marker;
    };

        // Tap detection: Leaflet's map 'click' only fires when the pointer moves
        // less than 3px between down and up (Draggable clickTolerance). A real
        // finger tap drifts more than that, so the click is swallowed and the
        // pin is never placed. Detect taps on the container ourselves with a
        // human-friendly 12px tolerance, plus a native-click fallback for
        // synthetic/programmatic clicks (which have no pointerdown/up).
        const placePin = (clientX: number, clientY: number) => {
                const rect = map.getContainer().getBoundingClientRect();
                const latlng = map.containerPointToLatLng(L.point(clientX - rect.left, clientY - rect.top));
                if (markerRef.current) {
                          markerRef.current.setLatLng(latlng);
                } else {
                          addMarker(latlng.lat, latlng.lng);
                }
                onChange({ lat: latlng.lat, lng: latlng.lng });
        };

        // Map controls (zoom + / −, attribution) sit inside the same
        // container, so their clicks must never place or move the pin.
        const isMapControlEvent = (e: Event) => {
                const target = e.target as HTMLElement | null;
                return !!target?.closest?.(".leaflet-control, .leaflet-bar");
        };
        const TAP_TOLERANCE_PX = 12;
        let downPoint: { x: number; y: number } | null = null;
        let suppressClickUntil = 0;
        const container = map.getContainer();
        const onPointerDown = (e: PointerEvent) => {
                if (isMapControlEvent(e)) {
                        downPoint = null;
                        return;
                }
                downPoint = { x: e.clientX, y: e.clientY };
        };
        const onPointerUp = (e: PointerEvent) => {
                if (isMapControlEvent(e)) {
                        downPoint = null;
                        return;
                }
                if (!downPoint) return;
                const moved = Math.hypot(e.clientX - downPoint.x, e.clientY - downPoint.y);
                downPoint = null;
                suppressClickUntil = Date.now() + 300;
                if (moved <= TAP_TOLERANCE_PX) placePin(e.clientX, e.clientY);
        };
        const onPointerCancel = () => {
                downPoint = null;
        };
        const onClick = (e: MouseEvent) => {
                if (isMapControlEvent(e)) return;
                if (Date.now() < suppressClickUntil) return;
                placePin(e.clientX, e.clientY);
        };
        container.addEventListener("pointerdown", onPointerDown);
        container.addEventListener("pointerup", onPointerUp);
        container.addEventListener("pointercancel", onPointerCancel);
        container.addEventListener("click", onClick);
    
    mapInstanceRef.current = map;
    
    return () => {
            container.removeEventListener("pointerdown", onPointerDown);
            container.removeEventListener("pointerup", onPointerUp);
            container.removeEventListener("pointercancel", onPointerCancel);
            container.removeEventListener("click", onClick);
            mapInstanceRef.current?.remove();
            mapInstanceRef.current = null;
      
      markerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !value) return;

    if (markerRef.current) {
      markerRef.current.setLatLng([value.lat, value.lng]);
    } else {
      const marker = L.marker([value.lat, value.lng], { draggable: true, icon: createPickupIcon() }).addTo(map);
      marker.on("dragend", () => {
        const pos = marker.getLatLng();
        onChange({ lat: pos.lat, lng: pos.lng });
      });
      markerRef.current = marker;
    }
    map.setView([value.lat, value.lng], map.getZoom());
  }, [value?.lat, value?.lng, onChange]);

  return (
    <div className="space-y-1.5">
      <p className="text-xs font-medium text-stone-600">Tap the map to place your pickup pin, or use your live location — the typed address is only extra info.</p>
      <p className="text-xs text-stone-400 font-medium">
        {value ? `📍 ${value.lat.toFixed(5)}, ${value.lng.toFixed(5)}` : "Tap on map to set pickup location"}
      </p>
      <div
        ref={mapRef}
        style={{ height, width: "100%" }}
        className="rounded-xl overflow-hidden border border-stone-200"
      />
      {geocoded && !value && (
        <p className="text-xs font-medium text-green-700 bg-green-50 border border-green-200 rounded-lg px-2.5 py-2">
          📍 Map centred on the typed address — tap the map to place the pin.
        </p>
      )}
      {geoHint && (
        <p className="text-xs font-medium text-stone-600 bg-stone-50 border border-stone-200 rounded-lg px-2.5 py-2" role="status">
          {geoHint}
        </p>
      )}
      {pinFarFromAddress !== null && (
        <p className="text-xs font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-2">
          ⚠️ Pin is {pinFarFromAddress.toFixed(1)} km from the typed address — drag the pin or tap the map near the address.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="button"
          onClick={handleUseLiveLocation}
          disabled={liveLocating}
          className="inline-flex items-center gap-1.5 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-xs font-semibold text-green-700 transition-colors hover:bg-green-100 disabled:opacity-60"
        >
          <Navigation className="h-4 w-4" />
          {liveLocating ? "Getting your live location…" : "Use my live location"}
        </button>
        {liveLocationError && (
          <p className="text-xs font-medium text-amber-700" role="alert">
            {liveLocationError}
          </p>
        )}
        {liveLocationApproximate && !liveLocationError && (
          <p className="text-xs font-medium text-amber-700">
            Approximate location (network fix, not exact GPS) — drag the pin if it isn’t exact.
          </p>
        )}
      </div>
    </div>
  );
}
