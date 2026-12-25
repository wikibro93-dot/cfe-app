"use client";

import { useState, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import { Camera, Plus, X } from "lucide-react";
import { useAppStore } from "@/store/appStore";
import { Button } from "@/components/ui/Button";
import { Input, Textarea } from "@/components/ui/Input";
import { Header } from "@/components/layout/Header";
import toast from "react-hot-toast";
import { useQueryClient } from "@tanstack/react-query";
import { uploadImage } from "@/lib/upload"; import { validateDishInput } from "@/lib/dish-validation";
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

export default function PostPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { userLocation, user } = useAppStore();
  const fileRef = useRef<HTMLInputElement>(null);

  const [form, setForm] = useState({
    title: "",
    description: "",
    category: "MAIN_COURSE",
    servings: "2",
    priceCredits: "5",
    priceMoney: "",
    pickupFrom: "",
    pickupTo: "",
    address: "",
    isSwappable: true,
    isFree: false,
    ingredients: [] as string[],
    tags: [] as string[],
  });
  const [image, setImage] = useState<string | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null); const [extraPreviews, setExtraPreviews] = useState<(string | null)[]>([null, null, null]); const [extraFiles, setExtraFiles] = useState<(File | null)[]>([null, null, null]); const extraFileRefs = useRef<(HTMLInputElement | null)[]>([]);
  const [ingredientInput, setIngredientInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [location, setLocation] = useState<{ lat: number; lng: number } | null>(userLocation);
  const [locationMethod, setLocationMethod] = useState<"map tap" | "current location" | null>(
    userLocation ? "current location" : null
  );
  const handleMapLocationChange = useCallback((loc: { lat: number; lng: number }) => {
    setLocation(loc);
    setLocationMethod("map tap");
  }, []);

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImageFile(file);
    const reader = new FileReader();
    reader.onload = (ev) => setImage(ev.target?.result as string);
    reader.readAsDataURL(file);
  };

  const handleExtraImageChange = (index: number) => (e: React.ChangeEvent<HTMLInputElement>) => { const file = e.target.files?.[0]; if (!file) return; setExtraFiles((prev) => prev.map((f, i) => (i === index ? file : f))); const reader = new FileReader(); reader.onload = (ev) => setExtraPreviews((prev) => prev.map((p, i) => (i === index ? (ev.target?.result as string) : p))); reader.readAsDataURL(file); }; const addIngredient = () => {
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
    const hasValidLocation =
      location &&
      Number.isFinite(location.lat) &&
      Number.isFinite(location.lng) &&
      location.lat >= -90 &&
      location.lat <= 90 &&
      location.lng >= -180 &&
      location.lng <= 180;
    if (!hasValidLocation) {
      return toast.error(
        form.address.trim()
          ? "Tap the map to place your pickup pin (or use your current location)"
          : "Set your location"
      );
    }

    if (!image && !imageFile) return toast.error("Add a photo of your dish"); setLoading(true);
    try {
      let imageUrl: string | null = null;
      if (imageFile) {
        // Shared, validated upload (type/size checked, Cloudinary URL verified).
        try {
          imageUrl = await uploadImage(imageFile);
        } catch (err: any) {
          toast.error(err.message || "Image upload failed");
          return;
        }
      }

      const extraUploaded: string[] = []; for (let i = 0; i < extraFiles.length; i++) { const f = extraFiles[i]; if (!f) continue; try { extraUploaded.push(await uploadImage(f)); } catch (err: any) { toast.error(err.message || "Image upload failed"); return; } } const uploadedImages = imageUrl ? [imageUrl, ...extraUploaded] : extraUploaded; const res = await fetch("/api/dishes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          ...form,
          image: imageUrl, images: uploadedImages,
          latitude: location.lat,
          longitude: location.lng,
          address: form.address,
          city: user?.city || "Unknown",
          country: user?.country || "Unknown",
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message);

      toast.success("Dish posted! 🎉");
      queryClient.invalidateQueries({ queryKey: ["dishes"] });
      router.push("/feed");
    } catch (err: any) {
      toast.error(err.message || "Failed to post dish");
    } finally {
      setLoading(false);
    }
  };

  const selectedCat = CATEGORIES.find((c) => c.value === form.category);

  return (
    <div>
      <Header title="Post a Dish" />

      <div className="px-4 py-4 space-y-5">
        {/* Image */}
        <div
          onClick={() => fileRef.current?.click()}
          className="relative h-48 bg-linear-to-br from-green-50 to-emerald-50 rounded-2xl border-2 border-dashed border-green-300 flex items-center justify-center cursor-pointer overflow-hidden hover:border-green-500 transition-colors"
        >
          {image ? (
            <img src={image} alt="dish" className="w-full h-full object-cover rounded-2xl" />
          ) : (
            <div className="text-center">
              <Camera size={32} className="text-green-400 mx-auto mb-2" />
              <p className="text-sm font-semibold text-green-600">Add photo 1 (required)</p>
              <p className="text-xs text-stone-400 mt-1">Tap to upload</p>
            </div>
          )}
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleImageChange} />
        </div>

        <div className="grid grid-cols-3 gap-2">{[0, 1, 2].map((idx) => (<div key={idx} onClick={() => extraFileRefs.current[idx]?.click()} className="relative h-24 bg-stone-100 rounded-xl border-2 border-dashed border-stone-300 flex items-center justify-center cursor-pointer overflow-hidden">{extraPreviews[idx] ? (<><img src={extraPreviews[idx] || ""} alt={`Extra photo ${idx + 2}`} className="w-full h-full object-cover" /><button type="button" onClick={(e) => { e.stopPropagation(); setExtraPreviews((prev) => prev.map((p, i) => (i === idx ? null : p))); setExtraFiles((prev) => prev.map((f, i) => (i === idx ? null : f))); }} className="absolute top-1 right-1 bg-black/50 text-white rounded-full p-1"><X size={14} /></button></>) : (<div className="text-center px-1"><Camera size={20} className="mx-auto text-stone-400" /><p className="text-xs text-stone-500 mt-1">Photo {idx + 2} (optional)</p></div>)}<input ref={(el) => { extraFileRefs.current[idx] = el; }} type="file" accept="image/*" className="hidden" onChange={handleExtraImageChange(idx)} /></div>))}</div> {/* Title */}
        <Input
          label="Dish Name *"
          placeholder="e.g. Mum&apos;s Biryani, Homemade Pasta..."
          value={form.title}
          onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
        />

        {/* Description */}
        <Textarea
          label="Description"
          placeholder="Tell people about your dish..."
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
            placeholder="2"
            value={form.servings}
            onChange={(e) => setForm((f) => ({ ...f, servings: e.target.value }))}
          />
          <Input
            label="Credits"
            type="number"
            min="0"
            placeholder="5"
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

        {/* Location */}
        <div className="bg-white rounded-2xl border border-stone-100 p-4">
          <div className="space-y-4">
            <div>
              <p className="text-sm font-bold text-stone-800">📍 Pickup Location</p>
              <p className="text-xs text-stone-500 mt-1">
                {location
                  ? `Pin set by ${locationMethod ?? "map tap"} · ${location.lat.toFixed(5)}, ${location.lng.toFixed(5)}`
                  : "No pickup pin set"}
              </p>
              <p className="text-xs text-stone-400 mt-1 break-words">
                Address: {form.address.trim() || "Not provided"}
              </p>
            </div>
            <Input
              label="Pickup address (optional — extra info)"
              placeholder="House / street / area (optional — extra info only)"
              autoComplete="street-address"
              value={form.address}
              onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
            />
            <div>
              <p className="text-xs text-stone-500 mb-2">
                Tap the map to place your pickup pin, or use your live location in the map — typing an address above is only extra info, and you can always tap the map to correct the pin.
              </p>
              <LocationPicker
                value={location}
                onChange={handleMapLocationChange}
                height="224px"
                address={form.address}
                onReverseGeocodedAddress={(label) => {
                  if (!form.address.trim()) setForm((f) => ({ ...f, address: label }));
                }}
              />
            </div>
          </div>
        </div>

        {/* Submit */}
        <Button fullWidth size="lg" onClick={handleSubmit} loading={loading}>
          🍽️ Post Dish
        </Button>
      </div>
    </div>
  );
}
