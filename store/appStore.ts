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
  radius: number; // km
  setUser: (user: User | null) => void;
  setLanguage: (language: Language) => void;
  setCurrency: (currency: CurrencyCode) => void;
  setUserLocation: (location: { lat: number; lng: number } | null) => void;
  setRadius: (radius: number) => void;
  logout: () => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      user: null,
      language: "en",
      currency: "USD",
      userLocation: null,
      radius: 15, // km
      setUser: (user) => set({ user }),
      setLanguage: (language) => set({ language }),
      setCurrency: (currency) => set({ currency }),
      setUserLocation: (userLocation) => set({ userLocation }),
      setRadius: (radius) => set({ radius }),
      logout: () => set({ user: null }),
    }),
    {
      name: "cfe-app-storage",
      partialize: (state) => ({
        user: state.user,
        language: state.language,
        currency: state.currency,
        userLocation: state.userLocation,
        radius: state.radius,
      }),
    }
  )
);
