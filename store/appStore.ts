import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Language } from "@/lib/i18n";
import type { CurrencyCode } from "@/lib/currency";

interface User {
  id: string;
  name: string;
  // Phone is null for social sign-in accounts (Google/Facebook).
  phone: string | null;
  email?: string | null;
  // True only when the email was verified by the sign-in provider.
  // An address added in the profile stays unverified.
  emailVerified?: boolean;
  role: string;
  credits: number;
  avatar?: string;
  latitude?: number;
  longitude?: number;
  city?: string;
  country?: string;
  currency: CurrencyCode;
  language: Language;
  isVerifiedCook: boolean;
  badges: string[];
  bio?: string;
  totalSwaps: number;
  totalDishes: number;
}

interface AppState {
  user: User | null;
  // NOTE: there is deliberately NO token field here anymore. The auth token
  // lives in an httpOnly cookie (see lib/middleware.ts) and is never stored
  // in localStorage, where any script could read it.
  language: Language;
  currency: CurrencyCode;
  userLocation: { lat: number; lng: number } | null;
  /** True when userLocation came from the low-accuracy retry (a
      network/cell fix, not GPS): distances from it are labelled
      approximate, never presented as exact. */
  userLocationApproximate: boolean;
  /** Epoch ms when userLocation was obtained — a fix older than
      VIEWER_LOCATION_STALE_MS (5 min) must be re-fetched, never reused. */
  userLocationAt: number | null;
  radius: number; // km
  notificationCount: number;
  
  setUser: (user: User | null) => void;
  setLanguage: (lang: Language) => void;
  setCurrency: (currency: CurrencyCode) => void;
  setUserLocation: (loc: { lat: number; lng: number } | null, approximate?: boolean) => void;
  setRadius: (radius: number) => void;
  setNotificationCount: (count: number) => void;
  updateCredits: (credits: number) => void;
  logout: () => Promise<void>;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      user: null,
      language: "en",
      currency: "USD",
      userLocation: null,
      userLocationApproximate: false,
      userLocationAt: null,
      radius: 5,
      notificationCount: 0,
      
      setUser: (user) => set({ user }),
      setLanguage: (language) => set({ language }),
      setCurrency: (currency) => set({ currency }),
      setUserLocation: (userLocation, approximate = false) =>
        set({
          userLocation,
          userLocationApproximate: userLocation ? approximate : false,
          userLocationAt: userLocation ? Date.now() : null,
        }),
      setRadius: (radius) => set({ radius }),
      setNotificationCount: (notificationCount) => set({ notificationCount }),
      updateCredits: (credits) =>
        set((state) => ({
          user: state.user ? { ...state.user, credits } : null,
        })),
      logout: async () => {
        // Await the server-side cookie clear BEFORE clearing local state, so
        // a navigation right after sign-out cannot race the cookie clear and
        // let the next /auth/me call revive the session from the cookie.
        
        try {
          await fetch("/api/auth/logout", { method: "POST" });
        } catch {
          // Still clear local state even if the request fails.
        }
        set({ user: null, notificationCount: 0 });
      },
    }),
    {
      name: "cfe-storage",
      partialize: (state) => ({
        user: state.user,
        language: state.language,
        currency: state.currency,
        radius: state.radius,
        userLocation: state.userLocation,
        userLocationApproximate: state.userLocationApproximate,
        userLocationAt: state.userLocationAt,
      }),
    }
  )
);
