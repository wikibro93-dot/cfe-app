"use client";

import { useState, useEffect, useRef } from "react";
import { useParams, useRouter } from "next/navigation";
import { Camera, Plus, X, MapPin, ArrowLeft } from "lucide-react";
import { useAppStore } from "@/store/appStore";
import { Button } from "@/components/ui/Button";
import { Input, Textarea } from "@/components/ui/Input";
import toast from "react-hot-toast";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { uploadImage } from "@/lib/upload"; import { getDishImages } from "@/lib/dish-images"; import { validateDishInput } from "@/lib/dish-validation";
import { toPickupLocalInput } from "@/lib/pickup-time";
import dynamic from "next/dynamic";

const LocationPicker = dynamic(
  () => import("@/components/map/DishMap").then((map) => map.LocationPicker),
  { ssr: false, loading: () => <div className="h-56 animate-shimmer rounded-xl" /> }
);

const CATEGORIES = [
  { value: "MAIN_COURSE", label: "Main Course", emoji: "🍛" },
  { value: "APPETIZER", label: "Appetizer", emoji: "🥗" },
  { value: "DESSERT", label: "Dessert", emoji: "🍰" },
  { value: "BREAKFAST", label: "Breakfast", emoji: "🍳" },
  { value: "SNACK", label: "Snack", emoji: "🍿" },
  { value: "BEVERAGE", label: "Beverage", emoji: "☕" },
  { value: "BAKED_GOODS", label: "Baked Goods", emoji: "🥐" },
  { value: "SOUP", label: "Soup", emoji: "🍲" },
  { value: "SALAD", label: "Salad", emoji: "🥙" },
  { value: "OTHER", label: "Other", emoji: "🍽️" },
];

export default function EditDishPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { userLocation, user, setUser } = useAppStore();
  const fileRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState({
    title: "",
    description: "",
    category: "MAIN_COURSE",
    servings: "2",
    priceCredits: "5",
    pickupFrom: "",
    pickupTo: "",
    address: "",
    city: "",
    country: "",
    isSwappable: true,
    isFree: false,
    ingredients: [] as string[],
    tags: [] as string[],
    status: "AVAILABLE" as string,
  });
  const [image, setImage] = useState<string | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imageRemoved, setImageRemoved] = useState(false); const [extraImages, setExtraImages] = useState<string[]>([]); const [extraFiles, setExtraFiles] = useState<(File | null)[]>([null, null, null]); const extraFileRefs = useRef<(HTMLInputElement | null)[]>([]);
  const [ingredientInput, setIngredientInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [location, setLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [geocodedArea, setGeocodedArea] = useState<{ city: string; country: string } | null>(null);

  // The edit route has no AuthGuard, and the store starts empty on a fresh
  // load (fresh tab, cleared site data, or a first visit straight to this
  // URL): without loading the session here, user is null and the ownership
  // check below wrongly shows "You can only edit your own dishes" for the
  // cook's own dish. Same fix as the dish detail page (B6). The ownership
  // gate waits for this check, so it never flashes the wrong message
  // while /api/auth/me is in flight.
  const [sessionChecked, setSessionChecked] = useState(!!user);
  useEffect(() => {
    if (user) {
      setSessionChecked(true);
      return;
    }
    let cancelled = false;
    fetch("/api/auth/me", { credentials: "same-origin" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled) return;
        if (data) setUser(data as any);
        setSessionChecked(true);
      })
      .catch(() => {
        if (!cancelled) setSessionChecked(true);
      });
    return () => {
      cancelled = true;
    };
  }, [user, setUser]);

  const loadDish = async () => {
    const res = await fetch(`/api/dishes/${id}`);
    if (!res.ok) throw new Error("Dish not found");
    const data = await res.json();
    // GET /api/dishes/:id returns the bare dish object (success() sends it
    // unwrapped), not { dish } — reading data.dish was always undefined.
    return data.dish ?? data;
  };

  const { data: dish, isLoading, error } = useQuery({
    queryKey: ["dish", id],
    queryFn: loadDish,
    enabled: !!id,
  });

  useEffect(() => {
    if (!dish) return;
    const pickupFromLocal = toPickupLocalInput(dish.pickupFrom);
    const pickupToLocal = toPickupLocalInput(dish.pickupTo);
    setForm({
      title: dish.title || "",
      description: dish.description || "",
      category: dish.category || "MAIN_COURSE",
      servings: String(dish.servings ?? 2),
      priceCredits: String(dish.priceCredits ?? 5),
      pickupFrom: pickupFromLocal,
      pickupTo: pickupToLocal,
      address: dish.address || "",
      city: dish.city || "",
      country: dish.country || "",
      isSwappable: dish.isSwappable ?? true,
      isFree: dish.isFree ?? false,
      ingredients: dish.ingredients || [],
      tags: dish.tags || [],
      status: dish.status || "AVAILABLE",
    });
    setImage(dish.image || null); setExtraImages(getDishImages(dish).slice(1));
    if (dish.latitude && dish.longitude) {
      setLocation({ lat: dish.latitude, lng: dish.longitude });
    } else if (userLocation) {
      setLocation(userLocation);
    }
    if (dish.city || dish.country) {
      setGeocodedArea({ city: dish.city || "Unknown", country: dish.country || "Unknown" });
    }
  }, [dish, userLocation]);

  const handleLocationChange = (loc: { lat: number; lng: number }) => {
    setLocation(loc);
    // The saved city/country no longer describe the pin once it moves.
    setGeocodedArea(null);
  };

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImageFile(file);
    setImageRemoved(false);
    const reader = new FileReader();
    reader.onload = (ev) => setImage(ev.target?.result as string);
    reader.readAsDataURL(file);
  };

  const handleExtraImageChange = (index: number) => (e: React.ChangeEvent<HTMLInputElement>) => { const file = e.target.files?.[0]; if (!file) return; setExtraFiles((prev) => prev.map((f, i) => (i === index ? file : f))); const reader = new FileReader(); reader.onload = (ev) => setExtraImages((prev) => { const next = [...prev]; next[index] = ev.target?.result as string; return next; }); reader.readAsDataURL(file); }; const addIngredient = () => {
    const val = ingredientInput.trim();
    if (val && !form.ingredients.includes(val)) {
      setForm((f) => ({ ...f, ingredients: [...f.ingredients, val] }));
      setIngredientInput("");
    }
  };

  const removeIngredient = (i: number) => {
    setForm((f) => ({ ...f, ingredients: f.ingredients.filter((_, idx) => idx !== i) }));
  };

  const handleSubmit = async () => {
    if (!form.title.trim()) return toast.error("Add a dish title");
    if (!form.pickupFrom || !form.pickupTo) return toast.error("Set pickup time"); const dishError = validateDishInput({ pickupFrom: form.pickupFrom, pickupTo: form.pickupTo, priceCredits: form.isFree ? undefined : Number(form.priceCredits), isFree: form.isFree }); if (dishError) return toast.error(dishError);
    if (!location) return toast.error("Set your location");

    setLoading(true);
    try {
      let imageUrl: string | null = image;
      if (imageFile) {
        try {
          imageUrl = await uploadImage(imageFile);
        } catch (err: any) {
          toast.error(err.message || "Image upload failed");
          return;
        }
      }
      if (imageRemoved) imageUrl = null; const extraUploaded: string[] = []; for (let i = 0; i < 3; i++) { const f = extraFiles[i]; if (f) { try { extraUploaded.push(await uploadImage(f)); } catch (err: any) { toast.error(err.message || "Image upload failed"); return; } } else if (extraImages[i]) extraUploaded.push(extraImages[i]); } const allImages = imageUrl ? [imageUrl, ...extraUploaded] : extraUploaded;

      const res = await fetch(`/api/dishes/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          ...form,
          image: imageUrl, images: allImages,
          latitude: location.lat,
          longitude: location.lng,
          address: form.address,
          city: geocodedArea?.city ?? form.city ?? dish.city,
          country: geocodedArea?.country ?? form.country ?? dish.country,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      toast.success("Dish updated! 🎉");
      queryClient.invalidateQueries({ queryKey: ["dish", id] });
      queryClient.invalidateQueries({ queryKey: ["dishes"] });
      router.push(`/dish/${id}`);
    } catch (err: any) {
      toast.error(err.message || "Failed to update dish");
    } finally {
      setLoading(false);
    }
  };

  if (isLoading || !sessionChecked) {
    return (
      <div className="min-h-screen bg-stone-50 p-4">
        <div className="space-y-4">
          <div className="h-8 w-24 bg-stone-200 rounded-lg animate-shimmer" />
          <div className="h-48 bg-stone-200 rounded-2xl animate-shimmer" />
          <div className="h-12 bg-stone-200 rounded-xl animate-shimmer" />
        </div>
      </div>
    );
  }

  if (error || !dish) {
    return (
      <div className="min-h-screen bg-stone-50 flex items-center justify-center p-4">
        <div className="text-center">
          <p className="text-stone-600 font-medium mb-4">Dish not found</p>
          <Button onClick={() => router.push("/feed")}>Back to Feed</Button>
        </div>
      </div>
    );
  }

  const isOwner = user?.id === dish.cookId;
  if (!isOwner) {
    return (
      <div className="min-h-screen bg-stone-50 flex items-center justify-center p-4">
        <div className="text-center">
          <p className="text-stone-600 font-medium mb-4">You can only edit your own dishes</p>
          <Button onClick={() => router.push(`/dish/${id}`)}>Back to Dish</Button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="flex items-center gap-2 px-4 pt-4">
        <button onClick={() => router.back()} className="p-2 rounded-full hover:bg-stone-100">
          <ArrowLeft size={20} className="text-stone-600" />
        </button>
        <h1 className="text-xl font-bold text-stone-800">Edit Dish</h1>
      </div>

      <div className="px-4 py-4 space-y-5">
        {/* Image */}
        <div
          onClick={() => fileRef.current?.click()}
          className="relative h-48 bg-linear-to-br from-green-50 to-emerald-50 rounded-2xl border-2 border-dashed border-green-300 flex items-center justify-center cursor-pointer overflow-hidden hover:border-green-500 transition-colors"
        >
          {image ? (
            <>
              <img src={image} alt="dish" className="w-full h-full object-cover rounded-2xl" />
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setImage(null);
                  setImageFile(null);
                  setImageRemoved(true);
                }}
                className="absolute top-2 right-2 bg-white rounded-full p-1.5 shadow-lg"
              >
                <X size={16} />
              </button>
            </>
          ) : (
            <div className="text-center">
              <Camera size={32} className="text-green-400 mx-auto mb-2" />
              <p className="text-sm font-semibold text-green-600">Add a photo</p>
              <p className="text-xs text-stone-400 mt-1">Tap to upload</p>
            </div>
          )}
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleImageChange} />
        </div>

        <div className="grid grid-cols-3 gap-2">{[0, 1, 2].map((idx) => (<div key={idx} onClick={() => extraFileRefs.current[idx]?.click()} className="relative h-24 bg-stone-100 rounded-xl border-2 border-dashed border-stone-300 flex items-center justify-center cursor-pointer overflow-hidden">{extraImages[idx] ? (<><img src={extraImages[idx]} alt={`Extra photo ${idx + 2}`} className="w-full h-full object-cover" /><button type="button" onClick={(e) => { e.stopPropagation(); setExtraImages((prev) => prev.map((p, i) => (i === idx ? "" : p))); setExtraFiles((prev) => prev.map((f, i) => (i === idx ? null : f))); }} className="absolute top-1 right-1 bg-black/50 text-white rounded-full p-1"><X size={14} /></button></>) : (<div className="text-center px-1"><Camera size={20} className="mx-auto text-stone-400" /><p className="text-xs text-stone-500 mt-1">Photo {idx + 2} (optional)</p></div>)}<input ref={(el) => { extraFileRefs.current[idx] = el; }} type="file" accept="image/*" className="hidden" onChange={handleExtraImageChange(idx)} /></div>))}</div> {/* Title */}
        <Input
          label="Dish Name *"
          value={form.title}
          onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
        />

        {/* Description */}
        <Textarea
          label="Description"
          value={form.description}
          onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
          rows={3}
        />

        {/* Category */}
        <div>
          <label className="block text-sm font-semibold text-stone-700 mb-2">Category</label>
          <div className="grid grid-cols-5 gap-2">
            {CATEGORIES.map((cat) => (
              <button
                key={cat.value}
                onClick={() => setForm((f) => ({ ...f, category: cat.value }))}
                className={`flex flex-col items-center gap-1 p-2 rounded-xl border transition-all ${
                  form.category === cat.value
                    ? "border-green-500 bg-green-50"
                    : "border-stone-200 bg-white"
                }`}
              >
                <span className="text-lg">{cat.emoji}</span>
                <span className="text-[10px] font-semibold text-stone-600 leading-tight text-center">
                  {cat.label.split(" ")[0]}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Servings + Price */}
        <div className="grid grid-cols-2 gap-3">
          <Input
            label="Servings *"
            type="number"
            min="1"
            value={form.servings}
            onChange={(e) => setForm((f) => ({ ...f, servings: e.target.value }))}
          />
          <Input
            label="Credits"
            type="number"
            min="0"
            value={form.priceCredits}
            onChange={(e) => setForm((f) => ({ ...f, priceCredits: e.target.value }))}
            disabled={form.isFree}
          />
        </div>

        {/* Pickup time */}
        <div className="grid grid-cols-2 gap-3">
          <Input
            label="Pickup From *"
            type="datetime-local"
            value={form.pickupFrom}
            onChange={(e) => setForm((f) => ({ ...f, pickupFrom: e.target.value }))}
          />
          <Input
            label="Pickup Until *"
            type="datetime-local"
            value={form.pickupTo}
            onChange={(e) => setForm((f) => ({ ...f, pickupTo: e.target.value }))}
          />
        </div>

        {/* Ingredients */}
        <div>
          <label className="block text-sm font-semibold text-stone-700 mb-2">Ingredients</label>
          <div className="flex gap-2 mb-2">
            <Input
              placeholder="Add ingredient"
              value={ingredientInput}
              onChange={(e) => setIngredientInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addIngredient()}
            />
            <Button variant="outline" onClick={addIngredient} size="md">
              <Plus size={16} />
            </Button>
          </div>
          {form.ingredients.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {form.ingredients.map((ing, i) => (
                <span key={i} className="flex items-center gap-1 bg-green-50 text-green-700 text-xs font-semibold px-2 py-1 rounded-full">
                  {ing}
                  <button onClick={() => removeIngredient(i)}>
                    <X size={12} />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Address */}
        <Input
          label="Address"
          value={form.address}
          onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
        />

        {/* City / Country */}
        <div className="grid grid-cols-2 gap-3">
          <Input
            label="City"
            value={form.city}
            onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))}
          />
          <Input
            label="Country"
            value={form.country}
            onChange={(e) => setForm((f) => ({ ...f, country: e.target.value }))}
          />
        </div>

        {/* Location — map with tap-to-place pin and "Use my live location" */}
        <div>
          <label className="flex items-center gap-1.5 text-sm font-semibold text-stone-700 mb-2">
            <MapPin className="h-4 w-4 text-stone-500" /> Location
          </label>
          <p className="text-xs text-stone-500 mb-2">
            Tap the map to place your pickup pin, or drag the pin to adjust it.
          </p>
          <LocationPicker
            value={location}
            onChange={handleLocationChange}
            address={form.address}
            onReverseGeocodedAddress={(label) => {
              if (!form.address.trim()) setForm((prev) => ({ ...prev, address: label }));
            }}
          />
        </div>

        {/* Status */}
        <div>
          <label className="block text-sm font-semibold text-stone-700 mb-2">Status</label>
          <div className="flex gap-2">
            {["AVAILABLE", "RESERVED", "PICKED_UP", "COMPLETED"].map((s) => (
              <button
                key={s}
                onClick={() => setForm((f) => ({ ...f, status: s }))}
                className={`px-3 py-2 text-xs font-semibold rounded-lg border transition-all ${
                  form.status === s
                    ? "border-green-500 bg-green-50 text-green-700"
                    : "border-stone-200 bg-white text-stone-600"
                }`}
              >
                {s.replace("_", " ")}
              </button>
            ))}
          </div>
        </div>

        {/* Toggles */}
        <div className="bg-white rounded-2xl border border-stone-100 divide-y divide-stone-100">
          {[
            { key: "isSwappable", label: "Allow dish swaps", emoji: "🔄", desc: "Others can offer a swap" },
            { key: "isFree", label: "Offer for free", emoji: "💚", desc: "No credits needed" },
          ].map(({ key, label, emoji, desc }) => (
            <div key={key} className="flex items-center justify-between p-4">
              <div>
                <p className="text-sm font-bold text-stone-800">{emoji} {label}</p>
                <p className="text-xs text-stone-400">{desc}</p>
              </div>
              <button
                onClick={() => setForm((f) => ({ ...f, [key]: !f[key as keyof typeof form] }))}
                className={`w-12 h-6 rounded-full transition-colors relative ${
                  form[key as keyof typeof form] ? "bg-green-500" : "bg-stone-200"
                }`}
              >
                <span
                  className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${
                    form[key as keyof typeof form] ? "translate-x-6" : "translate-x-0.5"
                  }`}
                />
              </button>
            </div>
          ))}
        </div>

        <Button fullWidth size="lg" onClick={handleSubmit} loading={loading}>
          💾 Save Changes
        </Button>
      </div>
    </div>
  );
}
