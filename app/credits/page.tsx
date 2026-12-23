"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAppStore } from "@/store/appStore";
import { Header } from "@/components/layout/Header";
import { Button } from "@/components/ui/Button";
import { format } from "date-fns";
import toast from "react-hot-toast";
import { TrendingUp, TrendingDown, Coins, Gift, Heart } from "lucide-react";

// NOTE: credit purchase is DISABLED (fix/critical-security). There is no
// Stripe integration, so purchases can never be verified — the old code
// minted credits from a client-supplied amount. The Buy tab and its
// "Payments processed securely via Stripe" claim were removed. Credits
// are earned by sharing dishes and spent/refunded through swaps only.

const TYPE_CONFIG: Record<string, { icon: string; color: string; sign: string }> = {
  EARNED: { icon: "🍽️", color: "text-green-600", sign: "+" },
  SPENT: { icon: "💸", color: "text-red-500", sign: "-" },
  PURCHASED: { icon: "💳", color: "text-blue-600", sign: "+" },
  DONATED: { icon: "💚", color: "text-emerald-600", sign: "-" },
  BONUS: { icon: "🎁", color: "text-amber-600", sign: "+" },
  REFERRAL: { icon: "👥", color: "text-purple-600", sign: "+" },
  REFUND: { icon: "↩️", color: "text-blue-500", sign: "+" },
};

export default function CreditsPage() {
  const { user, updateCredits } = useAppStore();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"overview" | "donate">("overview");
  const [donateAmount, setDonateAmount] = useState("5");
  const [loading, setLoading] = useState(false);

  // P3(b): always refetch on mount so the first render shows the true
  // balance and history from /api/credits — never the persisted store
  // value (which can be stale, e.g. the pre-pickup balance) and never a
  // premature "No transactions yet" while the fetch is still in flight.
  const { data, isLoading } = useQuery({
    queryKey: ["credits"],
    queryFn: async () => {
      // Auth is the httpOnly cookie — no token header is sent.
      const res = await fetch("/api/credits", { credentials: "same-origin" });
      return res.json();
    },
    enabled: !!user,
    refetchOnMount: "always",
  });

  // True only while the first fetch has not returned yet. The balance and
  // the history must not render their fallbacks (stale store balance /
  // empty state) until loading completes.
  const loadingCredits = isLoading && !data;

  const handleDonate = async () => {
    const amount = parseFloat(donateAmount);
    if (!amount || amount <= 0) {
      toast.error("Enter a valid amount");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/credits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ type: "DONATE", amount }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.message);
      toast.success(result.message || "Thank you! 💚");
      // Update credits after donation
      const newBalance = (user?.credits || 0) - amount;
      updateCredits(newBalance);
      queryClient.invalidateQueries({ queryKey: ["credits"] });
    } catch (error: any) {
      toast.error(error.message || "Failed to donate");
    } finally {
      setLoading(false);
    }
  };

  const transactions = data?.transactions || [];

  return (
    <div>
      <Header title="Credits" />

      <div className="px-4 pt-4 space-y-5">
        {/* Balance card */}
        <div className="bg-linear-to-br from-green-600 to-emerald-700 rounded-3xl p-6 text-white">
          <p className="text-green-200 text-sm font-semibold mb-1">Your Balance</p>
          <div className="flex items-end gap-2">
            {loadingCredits ? (
              <span className="inline-block h-12 w-24 rounded-lg bg-white/20 animate-pulse" aria-label="Loading balance" />
            ) : (
              <span className="font-playfair font-bold text-5xl">{data?.balance ?? user?.credits ?? 0}</span>
            )}
            <span className="text-green-200 text-lg mb-1">credits</span>
          </div>
          <p className="text-green-200 text-xs mt-2">Earn by sharing dishes • Spend to get dishes</p>
        </div>

        {/* Tab bar */}
        <div className="grid grid-cols-2 bg-white rounded-full p-1 border border-stone-200 shadow-sm">
          <button
            onClick={() => setTab("overview")}
            className={`py-2 rounded-full text-sm font-semibold transition-all ${
              tab === "overview" ? "bg-green-600 text-white shadow" : "text-stone-500"
            }`}
          >
            History
          </button>
          <button
            onClick={() => setTab("donate")}
            className={`py-2 rounded-full text-sm font-semibold transition-all ${
              tab === "donate" ? "bg-green-600 text-white shadow" : "text-stone-500"
            }`}
          >
            Donate
          </button>
        </div>

        {/* Overview tab */}
        {tab === "overview" && (
          <div className="space-y-2">
            {loadingCredits ? (
              <div className="space-y-2" aria-label="Loading history">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="bg-white rounded-xl p-4 border border-stone-100 animate-pulse">
                    <div className="h-4 w-3/4 rounded bg-stone-100" />
                    <div className="h-3 w-1/3 rounded bg-stone-100 mt-2" />
                  </div>
                ))}
              </div>
            ) : transactions.length === 0 ? (
              <div className="text-center py-10">
                <Coins size={40} className="text-stone-200 mx-auto mb-3" />
                <p className="text-stone-400 font-medium">No transactions yet</p>
                <p className="text-stone-300 text-xs mt-1">Post a dish to start earning credits</p>
              </div>
            ) : (
              transactions.map((tx: any) => {
                const config = TYPE_CONFIG[tx.type] || { icon: "•", color: "text-stone-400", sign: "" };
                return (
                  <div key={tx.id} className="bg-white rounded-xl p-4 border border-stone-100 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <span className="text-2xl">{config.icon}</span>
                      <div>
                        <p className="text-sm font-semibold text-stone-700">{tx.description}</p>
                        <p className="text-xs text-stone-400">{format(new Date(tx.createdAt), "MMM d, h:mm a")}</p>
                      </div>
                    </div>
                    <span className={`font-bold ${config.color}`}>
                      {config.sign}
                      {Math.abs(tx.amount)}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* Donate tab */}
        {tab === "donate" && (
          <div className="bg-white rounded-2xl p-5 border border-stone-100 space-y-4">
            <div className="flex items-center gap-2">
              <Heart className="text-red-500" size={22} />
              <h3 className="font-bold text-stone-800">Donate Credits</h3>
            </div>
            <p className="text-sm text-stone-500">
              Share your credits with the community pool. They help neighbors who can&apos;t afford meals get food.
            </p>
            <div className="flex gap-2">
              {[5, 10, 20].map((amount) => (
                <button
                  key={amount}
                  onClick={() => setDonateAmount(amount.toString())}
                  className={`flex-1 py-2 rounded-xl border-2 font-semibold text-sm transition-all ${
                    donateAmount === amount.toString() ? "border-green-600 text-green-700 bg-green-50" : "border-stone-200 text-stone-500"
                  }`}
                >
                  {amount}
                </button>
              ))}
            </div>
            <div>
              <label className="text-xs font-bold text-stone-600">AMOUNT</label>
              <input
                type="number"
                value={donateAmount}
                onChange={(e) => setDonateAmount(e.target.value)}
                className="w-full mt-1 px-4 py-3 rounded-xl border border-stone-200 outline-none focus:border-green-500"
                placeholder="Enter amount"
              />
            </div>
            <Button onClick={handleDonate} disabled={loading} fullWidth>
              {loading ? "Donating..." : "Donate Credits"}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
