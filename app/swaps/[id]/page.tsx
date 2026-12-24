"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, useParams } from "next/navigation";
import Link from "next/link";
import { useAppStore } from "@/store/appStore";
import { Header } from "@/components/layout/Header";
import { Button } from "@/components/ui/Button";
import { ShareWhatsAppLocation } from "@/components/ShareWhatsAppLocation";
import { ChatBubble } from "@/components/chat/ChatPanel";
import { buildWhatsAppUrl, shouldShowWhatsAppButton } from "@/lib/whatsapp";
import {
  MapPin,
  Calendar,
  Clock,
  User,
  Star,
  MessageSquare,
  Check,
  X,
  Loader2,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { formatPickupDayLabel, formatPickupTime } from "@/lib/pickup-time";
import { isRatingDue } from "@/lib/rating";
import toast from "react-hot-toast";

export default function SwapDetailsPage() {
  const params = useParams();
  const { user } = useAppStore();
  const router = useRouter();
  const swapId = params.id as string;
  const queryClient = useQueryClient();

  const { data: swap, isLoading } = useQuery({
    queryKey: ["swap", swapId],
    queryFn: async () => {
      const res = await fetch(`/api/swaps/${swapId}`);
      if (!res.ok) {
        throw new Error("Failed to fetch swap");
      }
      return res.json();
    },
    enabled: !!swapId,
  });

  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [showReportDialog, setShowReportDialog] = useState(false);
  const [reportReason, setReportReason] = useState("");
  const [showChat, setShowChat] = useState(false);

  const handleSwapAction = async (action: string) => {
    setActionLoading(action);
    try {
      const res = await fetch(`/api/swaps/${swapId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to update swap");
      }

      const data = await res.json();
      toast.success(data.message || "Swap updated successfully");
      queryClient.invalidateQueries({ queryKey: ["swap", swapId] });
      queryClient.invalidateQueries({ queryKey: ["swaps"] });
      queryClient.invalidateQueries({ queryKey: ["user"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to update swap");
    } finally {
      setActionLoading(null);
    }
  };

  const handleReport = async () => {
    if (!reportReason.trim()) {
      toast.error("Please provide a reason for reporting");
      return;
    }

    setActionLoading("report");
    try {
      const res = await fetch(`/api/swaps/${swapId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "report", reason: reportReason }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to report swap");
      }

      toast.success("Swap reported. Our team will review it.");
      setShowReportDialog(false);
      setReportReason("");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to report swap");
    } finally {
      setActionLoading(null);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-stone-50 dark:bg-stone-900">
        <Header />
        <div className="max-w-3xl mx-auto px-4 py-6">
          <div className="animate-pulse space-y-4">
            <div className="h-8 bg-stone-200 dark:bg-stone-800 rounded w-1/3" />
            <div className="h-48 bg-stone-200 dark:bg-stone-800 rounded-2xl" />
            <div className="h-32 bg-stone-200 dark:bg-stone-800 rounded-2xl" />
          </div>
        </div>
      </div>
    );
  }

  if (!swap) {
    return (
      <div className="min-h-screen bg-stone-50 dark:bg-stone-900">
        <Header />
        <div className="max-w-3xl mx-auto px-4 py-6 text-center">
          <p className="text-stone-600 dark:text-stone-400">Swap not found</p>
          <Button onClick={() => router.push("/swaps")} className="mt-4">
            Back to Swaps
          </Button>
        </div>
      </div>
    );
  }

  const isBuyer = user?.id === swap.buyerId;
  const isCook = user?.id === swap.dish.cookId;
  const otherUser = isBuyer ? swap.dish.cook : swap.buyer;
  const whatsappUrl = buildWhatsAppUrl(swap);
  const showWhatsApp = shouldShowWhatsAppButton(swap);
  const ratingDue = isRatingDue(swap);
  const canRate = isBuyer && swap.status === "COMPLETED" && !swap.rating && ratingDue;

  const statusColor = {
    PENDING: "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300",
    ACCEPTED: "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300",
    PICKED_UP: "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300",
    COMPLETED: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300",
    CANCELLED: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300",
    DISPUTED: "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-300",
  }[swap.status] || "bg-stone-100 text-stone-600";

  return (
    <div className="min-h-screen bg-stone-50 dark:bg-stone-900 pb-24">
      <Header />
      <main className="max-w-3xl mx-auto px-4 py-6 space-y-4">
        {/* Header */}
        <div className="flex items-center gap-3">
          <button
            onClick={() => router.back()}
            className="p-2 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-full"
            aria-label="Go back"
          >
            ←
          </button>
          <div>
            <h1 className="text-xl font-bold text-stone-900 dark:text-white">Swap Details</h1>
            <p className="text-sm text-stone-500 dark:text-stone-400">
              {swap.dish.title} · {swap.status}
            </p>
          </div>
        </div>

        {/* Status Banner */}
        <div className={`rounded-2xl p-4 ${statusColor}`}>
          <div className="flex items-center justify-between">
            <div>
              <p className="font-bold">
                {swap.status === "PENDING" && "⏳ Waiting for cook to accept"}
                {swap.status === "ACCEPTED" && "✅ Accepted — ready for pickup"}
                {swap.status === "PICKED_UP" && "📦 Picked up"}
                {swap.status === "COMPLETED" && "⭐ Completed"}
                {swap.status === "CANCELLED" && "❌ Cancelled"}
                {swap.status === "DISPUTED" && "⚠️ Under review"}
              </p>
              <p className="text-sm opacity-80">
                {swap.status === "PENDING" && "The cook will review your request soon."}
                {swap.status === "ACCEPTED" && "Head to the pickup location during the pickup window."}
                {swap.status === "PICKED_UP" && "Enjoy your meal! The swap will complete shortly."}
                {swap.status === "COMPLETED" && "Swap completed successfully."}
                {swap.status === "CANCELLED" && "This swap was cancelled."}
                {swap.status === "DISPUTED" && "This swap is being reviewed by our team."}
              </p>
            </div>
            <span className="text-3xl">{swap.status === "COMPLETED" ? "🎉" : "📋"}</span>
          </div>
        </div>

        {/* Dish Info */}
        <div className="bg-white dark:bg-stone-800 rounded-2xl border border-stone-100 dark:border-stone-700 overflow-hidden shadow-sm">
          <div className="flex gap-4 p-4">
            {swap.dish.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={swap.dish.image} alt={swap.dish.title} className="w-24 h-24 rounded-xl object-cover shrink-0" />
            ) : (
              <div className="w-24 h-24 rounded-xl bg-green-50 dark:bg-green-900/20 flex items-center justify-center text-4xl shrink-0">
                🍛
              </div>
            )}
            <div className="flex-1 min-w-0">
              <h2 className="font-bold text-stone-900 dark:text-white text-lg">{swap.dish.title}</h2>
              <p className="text-sm text-stone-500 dark:text-stone-400 line-clamp-2">{swap.dish.description}</p>
              <div className="flex items-center gap-3 mt-2 text-sm text-stone-600 dark:text-stone-300">
                <span className="font-bold text-green-600">{swap.dish.isFree ? "Free" : `${swap.creditsUsed} credits`}</span>
                <span>·</span>
                <span>{swap.dish.servings} servings</span>
                <span>·</span>
                <span>{swap.dish.city}</span>
              </div>
              <Link href={`/dish/${swap.dish.id}`} className="text-sm text-green-600 font-medium hover:underline mt-1 inline-block">
                View dish →
              </Link>
            </div>
          </div>
        </div>

        {/* Participants */}
        <div className="bg-white dark:bg-stone-800 rounded-2xl border border-stone-100 dark:border-stone-700 p-4 shadow-sm">
          <h2 className="font-bold text-stone-900 dark:text-white mb-3">People</h2>
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-green-100 dark:bg-green-900/30 flex items-center justify-center text-lg font-bold text-green-700 dark:text-green-300">
                {swap.dish.cook.name[0].toUpperCase()}
              </div>
              <div className="flex-1">
                <p className="font-medium text-stone-900 dark:text-white">{swap.dish.cook.name} {isCook && "(You)"}</p>
                <p className="text-sm text-stone-500 dark:text-stone-400">Cook {swap.dish.cook.isVerifiedCook && "✓ Verified"}</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center text-lg font-bold text-blue-700 dark:text-blue-300">
                {swap.buyer.name[0].toUpperCase()}
              </div>
              <div className="flex-1">
                <p className="font-medium text-stone-900 dark:text-white">{swap.buyer.name} {isBuyer && "(You)"}</p>
                <p className="text-sm text-stone-500 dark:text-stone-400">Buyer</p>
              </div>
            </div>
          </div>
        </div>

        {/* Swap Details */}
        <div className="bg-white dark:bg-stone-800 rounded-2xl border border-stone-100 dark:border-stone-700 p-4 shadow-sm">
          <h2 className="font-bold text-stone-900 dark:text-white mb-3">Swap Details</h2>
          <div className="divide-y divide-stone-100 dark:divide-stone-700">
            <div className="flex justify-between py-2">
              <span className="text-sm text-stone-500">Pickup Time</span>
              <span className="text-sm font-medium text-stone-900 dark:text-white">
                {formatPickupDayLabel(swap.dish.pickupFrom)} {formatPickupTime(swap.dish.pickupFrom, swap.dish.pickupTo)}
              </span>
            </div>
            <div className="flex justify-between py-2">
              <span className="text-sm text-stone-500">Pickup Address</span>
              <span className="text-sm font-medium text-stone-900 dark:text-white text-right max-w-[60%]">{swap.dish.address || swap.dish.city}</span>
            </div>
            <div className="flex justify-between py-2">
              <span className="text-sm text-stone-500">Credits Used</span>
              <span className="text-sm font-medium text-stone-900 dark:text-white">{swap.creditsUsed} credits</span>
            </div>
            <div className="flex justify-between py-2">
              <span className="text-sm text-stone-500">Created</span>
              <span className="text-sm font-medium text-stone-900 dark:text-white">{new Date(swap.createdAt).toLocaleDateString()}</span>
            </div>
          </div>
        </div>

        {/* Rating (given by the buyer after pickup) */}
        {swap.rating && (
          <div className="bg-white dark:bg-stone-800 rounded-2xl border border-amber-100 dark:border-amber-900/40 p-4 shadow-sm">
            <h2 className="font-bold text-stone-900 dark:text-white mb-2">Rating</h2>
            <div className="flex items-center gap-1" aria-label={`Rated ${swap.rating.rating} out of 5 stars`}>
              {[1, 2, 3, 4, 5].map((i) => (
                <Star
                  key={i}
                  size={20}
                  className={i <= swap.rating.rating ? "fill-amber-400 text-amber-400" : "text-stone-300 dark:text-stone-600"}
                />
              ))}
              <span className="ml-2 text-sm font-bold text-stone-900 dark:text-white">{swap.rating.rating}/5</span>
            </div>
            {swap.rating.comment && (
              <p className="mt-2 text-sm text-stone-600 dark:text-stone-300">&quot;{swap.rating.comment}&quot;</p>
            )}
            <p className="mt-1 text-xs text-stone-400">
              Rated by {swap.rating.raterId === swap.buyer.id ? swap.buyer.name : swap.dish.cook.name}
            </p>
          </div>
        )}

        {/* Actions */}
        <div className="bg-white dark:bg-stone-800 rounded-2xl border border-stone-100 dark:border-stone-700 p-4 shadow-sm space-y-2">
          <h2 className="font-bold text-stone-900 dark:text-white mb-3">Actions</h2>

          {(swap.status === "PENDING" || swap.status === "ACCEPTED") && (
            <div className="flex gap-2">
              <Button onClick={() => setShowChat(true)} className="flex-1" variant="outline">
                <MessageSquare size={16} className="mr-2" /> Chat with {otherUser.name.split(" ")[0]}
              </Button>
              {showWhatsApp && whatsappUrl && (
                <ShareWhatsAppLocation swap={swap} whatsappUrl={whatsappUrl} />
              )}
            </div>
          )}

          {isCook && swap.status === "PENDING" && (
            <div className="flex gap-2">
              <Button
                onClick={() => handleSwapAction("accept")}
                disabled={actionLoading !== null}
                className="flex-1 bg-green-600 hover:bg-green-700"
              >
                {actionLoading === "accept" ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} className="mr-1" />}
                Accept
              </Button>
              <Button onClick={() => handleSwapAction("reject")} disabled={actionLoading !== null} className="flex-1" variant="outline">
                {actionLoading === "reject" ? <Loader2 size={16} className="animate-spin" /> : <X size={16} className="mr-1" />}
                Decline
              </Button>
            </div>
          )}

          {isBuyer && swap.status === "ACCEPTED" && (
            <Button onClick={() => handleSwapAction("confirm_pickup")} disabled={actionLoading !== null} className="w-full bg-green-600 hover:bg-green-700">
              {actionLoading === "confirm_pickup" ? <Loader2 size={16} className="animate-spin mr-2" /> : <Check size={16} className="mr-2" />}
              Confirm Pickup
            </Button>
          )}

          {canRate && (
            <Button onClick={() => router.push(`/swaps/${swap.id}/rate`)} className="w-full bg-amber-500 hover:bg-amber-600">
              <Star size={16} className="mr-2" /> Rate Swap
            </Button>
          )}

          {swap.status === "PENDING" && (
            <Button onClick={() => handleSwapAction("cancel")} disabled={actionLoading !== null} className="w-full" variant="outline">
              Cancel Swap
            </Button>
          )}

          <Button onClick={() => setShowReportDialog(true)} className="w-full" variant="outline">
            Report Issue
          </Button>
        </div>

        {/* Report Dialog */}
        {showReportDialog && (
          <div className="fixed inset-0 bg-black/50 flex items-end justify-center z-50 p-4">
            <div className="bg-white dark:bg-stone-800 rounded-2xl p-4 w-full max-w-md space-y-3">
              <h3 className="font-bold text-stone-900 dark:text-white">Report this swap</h3>
              <textarea
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                placeholder="What went wrong?"
                className="w-full border border-stone-200 dark:border-stone-700 rounded-xl p-3 text-sm bg-white dark:bg-stone-900 text-stone-900 dark:text-white"
                rows={3}
              />
              <div className="flex gap-2">
                <Button onClick={handleReport} disabled={actionLoading === "report"} className="flex-1 bg-red-600 hover:bg-red-700">
                  {actionLoading === "report" ? "Reporting..." : "Submit Report"}
                </Button>
                <Button onClick={() => setShowReportDialog(false)} variant="outline" className="flex-1">
                  Cancel
                </Button>
              </div>
            </div>
          </div>
        )}
      </main>

      {showChat && (
        <ChatBubble
          swapId={swap.id}
          otherUserName={otherUser.name}
          otherUserId={otherUser.id}
          onClose={() => setShowChat(false)}
        />
      )}
    </div>
  );
}
