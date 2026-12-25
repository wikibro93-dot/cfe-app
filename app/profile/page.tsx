"use client";

import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAppStore } from "@/store/appStore";
import { Header } from "@/components/layout/Header";
import { Button } from "@/components/ui/Button";
import { Input, Textarea } from "@/components/ui/Input";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { LogOut, Globe, DollarSign, Shield } from "lucide-react";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { translations, type Language } from "@/lib/i18n";
import { CURRENCIES, type CurrencyCode } from "@/lib/currency";
import Link from "next/link";
import { signOut } from "firebase/auth";
import { getFirebaseAuth } from "@/lib/firebase-client";
import { isValidWhatsAppNumber, normalizeWhatsAppNumber, getWhatsAppCountryCode, splitWhatsAppNumber, combineWhatsAppNumber, getCallingCodeFromLocale } from "@/lib/whatsapp";

const BADGE_EMOJI: Record<string, string> = {
  top_donor: "💚 Top Donor",
  top_cook: "👨‍🍳 Top Cook",
  hot_dish: "🔥 Hot Dish",
  verified: "✅ Verified",
};

export default function ProfilePage() {
  const { user, setUser, logout, setLanguage, setCurrency, language, currency, updateCredits } = useAppStore();
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ name: user?.name || "", email: user?.email || "", bio: user?.bio || "", phone: user?.phone || "" });
  const [saving, setSaving] = useState(false);

  // Fetch current user data to get updated credits
  const { data: currentUser } = useQuery({
    queryKey: ["currentUser"],
    queryFn: async () => {
      // Auth is the httpOnly cookie — no token header is sent.
      const res = await fetch("/api/auth/me", { credentials: "same-origin" });
      return res.json();
    },
    enabled: !!user,
    refetchInterval: 30000, // Refetch every 30 seconds to get updated credits
  });

  // Update credits in store when currentUser data changes
  // (/api/auth/me returns the user fields at the top level, not nested.)
  useEffect(() => {
    if (currentUser?.credits !== undefined) {
      updateCredits(currentUser.credits);
    }
  }, [currentUser, updateCredits]);

  // Keep the edit form in sync with the signed-in user (the form is
  // initialised once, before the user has loaded).
  useEffect(() => {
    if (user && !editing) {
      setForm({ name: user.name || "", email: user.email || "", bio: user.bio || "", phone: phoneParts.nationalNumber });
    setPhoneCode(phoneParts.countryCode ?? "");
    }
  }, [user, editing]);

  const { data: myDishes } = useQuery({
    queryKey: ["myDishes"],
    queryFn: async () => {
      const res = await fetch("/api/dishes?cookId=me", { credentials: "same-origin" });
      return res.json();
    },
    enabled: !!user,
  });

  // WhatsApp country code, detected from the user's country — never
// assumed. Priority: the saved country, then a dish pin's country,
// then the device locale. When nothing is known, the user types the
// code instead of us guessing one.
const savedCountry = user?.country ?? currentUser?.country;
const dishCountry = myDishes?.dishes?.find(
  (dish: any) => dish.country && dish.country !== "Unknown"
)?.country as string | undefined;
const detectedCode =
  getWhatsAppCountryCode(savedCountry ?? dishCountry) ??
  getCallingCodeFromLocale(typeof navigator !== "undefined" ? navigator.language : null);
const phoneParts = splitWhatsAppNumber(user?.phone, savedCountry ?? dishCountry ?? undefined);
const displayedCode = phoneParts.countryCode ?? detectedCode;
const [phoneCode, setPhoneCode] = useState("");

const handleSave = async () => {
    const saveCode = displayedCode ?? phoneCode;
  const typedPhone = form.phone.trim();
  const fullPhone = typedPhone ? combineWhatsAppNumber(saveCode, typedPhone) : "";
    if (fullPhone && !isValidWhatsAppNumber(fullPhone)) {
      toast.error("Enter a valid WhatsApp number (digits, optional leading +)");
      return;
    }
    const email = form.email.trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      toast.error("Enter a valid email address");
      return;
    }
    const normalizedPhone = fullPhone ? normalizeWhatsAppNumber(fullPhone, saveCode || undefined) ?? "" : "";
    setSaving(true);
    try {
      const res = await fetch("/api/auth/me", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ ...form, phone: normalizedPhone, language, currency }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      // An added or changed email is stored unverified (the app has no
      // email-verification flow); an unchanged email keeps its status.
      const emailChanged = email.toLowerCase() !== (user!.email?.toLowerCase() ?? "");
      setUser({
        ...user!,
        ...form,
        email: email ? email.toLowerCase() : null,
        emailVerified: emailChanged ? false : user!.emailVerified,
        phone: normalizedPhone,
        language,
        currency,
      });
      toast.success("Profile updated!");
      setEditing(false);
    } catch (err: any) {
      toast.error(err.message || "Update failed");
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = async () => {
    const auth = getFirebaseAuth();
    if (auth) {
      await signOut(auth);
    }
    await logout();
    router.replace("/login");
  };

  if (!user) return null;

  const dishes = myDishes?.dishes || [];

  return (
    <div>
      <Header title="Profile" />
      <div className="px-4 pt-4 space-y-5">
        {/* Avatar + name */}
        <div className="bg-white rounded-3xl p-6 border border-stone-100 text-center">
          <div className="w-20 h-20 rounded-full bg-linear-to-br from-green-400 to-emerald-600 flex items-center justify-center text-white text-3xl font-bold mx-auto">
            {user.name[0].toUpperCase()}
          </div>
          <h2 className="font-playfair font-bold text-2xl text-stone-900">{user.name}</h2>
          {user.isVerifiedCook && (
            <span className="text-xs bg-green-100 text-green-700 font-bold px-3 py-1 rounded-full mt-2 inline-block">
              ✓ Verified Cook
            </span>
          )}
          {user.bio && <p className="text-sm text-stone-500 mt-2">{user.bio}</p>}
          {user.email ? (
            <p className="text-sm text-stone-500 mt-1">
              {user.email} {user.emailVerified ? "(verified)" : "(not verified)"}
            </p>
          ) : (
            <p className="text-sm text-stone-400 mt-1">No email added yet</p>
          )}
          {/* Stats */}
          {currentUser && (
          <p className="text-sm text-stone-600 mt-2">
            {currentUser.ratingCount > 0 ? (
              <>
                <span className="text-amber-500">★</span> {currentUser.ratingAverage?.toFixed(1)} · {currentUser.ratingCount} {currentUser.ratingCount === 1 ? "rating" : "ratings"}
              </>
            ) : (
              "No ratings yet"
            )}
          </p>
        )}
        <div className="grid grid-cols-3 gap-4 mt-4 pt-4 border-t border-stone-50">
            {[
              { label: "Dishes", value: user.totalDishes },
              { label: "Swaps", value: user.totalSwaps },
              { label: "Credits", value: Math.round(user.credits) },
            ].map(({ label, value }) => (
              <div key={label}>
                <p className="font-bold text-xl text-stone-900">{value}</p>
                <p className="text-xs text-stone-400 font-medium">{label}</p>
              </div>
            ))}
          </div>
          {/* Badges */}
          {user.badges?.length > 0 && (
            <div className="flex flex-wrap justify-center gap-2 mt-3">
              {user.badges.map((badge: string) => (
                <span key={badge} className="text-xs bg-amber-50 text-amber-700 font-bold px-3 py-1 rounded-full">
                  {BADGE_EMOJI[badge] || badge}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Edit profile */}
        {!editing ? (
          <Button variant="outline" fullWidth onClick={() => setEditing(true)}>
            Edit Profile
          </Button>
        ) : (
          <div className="bg-white rounded-2xl p-4 border border-stone-100 space-y-3">
            <h3 className="font-bold text-stone-800">Edit Profile</h3>
            <Input
              label="Name"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            />
            <Input
              label="Email"
              value={form.email}
              onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
            />
            <p className="text-xs text-stone-500">
              {user.emailVerified && form.email.trim().toLowerCase() === (user.email ?? "").toLowerCase()
                ? "Verified by your sign-in provider."
                : "An address added here stays unverified — it is never used to sign you in."}
            </p>
            <Textarea
              label="Bio"
              value={form.bio}
              onChange={(e) => setForm((f) => ({ ...f, bio: e.target.value }))}
              rows={3}
              placeholder="Tell the community about yourself..."
            />
              <label className="block text-sm font-semibold text-stone-700 mb-1.5">WhatsApp number</label>
<div className="flex items-center gap-2">
  {displayedCode ? (
    <span className="shrink-0 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2.5 text-sm font-medium text-stone-700">+{displayedCode}</span>
  ) : (
    <input
      type="tel"
      inputMode="tel"
      value={phoneCode}
      onChange={(e) => setPhoneCode(e.target.value.replace(/[^0-9]/g, ""))}
      placeholder="Code"
      aria-label="Country code"
      className="w-20 shrink-0 rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-sm font-medium"
    />
  )}
  <div className="flex-1 min-w-0">
    <Input
      value={form.phone}
      onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
      placeholder="300 1234567"
      inputMode="tel"
    />
  </div>
</div>
            <p className="text-xs text-stone-500">
              Only shared with confirmed swap partners for pickup coordination.
            </p>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setEditing(false)} fullWidth>Cancel</Button>
              <Button onClick={handleSave} loading={saving} fullWidth>Save</Button>
            </div>
          </div>
        )}

        {/* My dishes — previously fetched but never rendered */}
        {dishes.length > 0 && (
          <div className="bg-white rounded-2xl border border-stone-100 p-4">
            <h3 className="font-bold text-stone-800 mb-3">🍽️ My Dishes</h3>
            <div className="space-y-2">
              {dishes.map((dish: any) => (
                <Link key={dish.id} href={`/dish/${dish.id}`}>
                  <div className="flex items-center gap-3 p-2 rounded-xl hover:bg-stone-50 transition-colors">
                    {dish.image ? (
                      <img src={dish.image} alt={dish.title} className="w-12 h-12 rounded-xl object-cover shrink-0" />
                    ) : (
                      <div className="w-12 h-12 rounded-xl bg-green-50 flex items-center justify-center text-xl shrink-0"></div>
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-bold text-stone-800 truncate">{dish.title}</p>
                      <p className="text-xs text-stone-400">{dish.status?.replace("_", " ")} • {dish.isFree ? "Free" : `${dish.priceCredits} credits`}</p>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        )}

        {/* Language & Currency */}
        <div className="bg-white rounded-2xl border border-stone-100 divide-y divide-stone-50">
          <div className="p-4">
            <div className="flex items-center gap-2 mb-2">
              <Globe size={16} className="text-green-600" />
              <label className="text-sm font-bold text-stone-700">Language</label>
            </div>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as Language)}
              className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-green-500"
            >
              <option value="en">🇬🇧 English</option>
              <option value="ur">🇵🇰 اردو (Urdu)</option>
              <option value="de">🇩🇪 Deutsch</option>
              <option value="es">🇪🇸 Español</option>
            </select>
          </div>
          <div className="p-4">
            <div className="flex items-center gap-2 mb-2">
              <DollarSign size={16} className="text-green-600" />
              <label className="text-sm font-bold text-stone-700">Currency</label>
            </div>
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
              className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-green-500"
            >
              {Object.entries(CURRENCIES).map(([code, { name, symbol }]) => (
                <option key={code} value={code}>
                  {symbol} {code} — {name}
                </option>
              ))}
            </select>
          </div>
          <div className="p-4">
            <div className="flex items-center gap-2 mb-3">
              <Globe size={16} className="text-green-600" />
              <label className="text-sm font-bold text-stone-700">Appearance</label>
            </div>
            <ThemeToggle />
          </div>
        </div>

        {/* Admin link */}
        {(user.role === "ADMIN" || user.role === "MODERATOR") && (
          <Link href="/admin">
            <div className="bg-stone-900 rounded-2xl p-4 flex items-center gap-3 text-white">
              <Shield size={20} />
              <span className="font-bold">Admin Dashboard</span>
            </div>
          </Link>
        )}

        {/* Logout */}
        <Button variant="danger" fullWidth onClick={handleLogout}>
          <LogOut size={16} /> Sign Out
        </Button>
        <p className="text-center text-xs text-stone-300 pb-4">
          CFE v1.0{process.env.NEXT_PUBLIC_COMMIT_SHA ? ` · ${process.env.NEXT_PUBLIC_COMMIT_SHA}` : ""} · Built with ❤️ for communities everywhere
        </p>
      </div>
    </div>
  );
}
