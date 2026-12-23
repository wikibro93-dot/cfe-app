"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAppStore } from "@/store/appStore";
import { Header } from "@/components/layout/Header";
import { Button } from "@/components/ui/Button";
import { formatDistanceToNow } from "date-fns";
import toast from "react-hot-toast";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

export default function NotificationsPage() {
  const { user, setNotificationCount, notificationCount } = useAppStore();
  const queryClient = useQueryClient();
  const router = useRouter();

  const { data, isLoading } = useQuery({
    queryKey: ["notifications"],
    queryFn: async () => {
      // Auth is the httpOnly cookie — no token header is sent.
      const res = await fetch("/api/users/notifications", { credentials: "same-origin" });
      return res.json();
    },
    enabled: !!user,
    // M3: poll so new chat and swap notifications appear while the app
    // is open; the effect below syncs the header badge from each refetch.
    refetchInterval: 15_000,
  });

  // Update notification count in store when data is fetched
  useEffect(() => {
    if (data?.unreadCount !== undefined) {
      setNotificationCount(data.unreadCount);
    }
  }, [data, setNotificationCount]);

  const markAllRead = async () => {
    await fetch("/api/users/notifications", {
      method: "PUT",
      credentials: "same-origin",
    });
    setNotificationCount(0);
    queryClient.invalidateQueries({ queryKey: ["notifications"] });
    toast.success("All marked as read");
  };

  const handleNotificationClick = async (notif: any) => {
    // Mark as read — PATCH /api/users/notifications/[id] now exists
    // (the old code called this path and always got a 404).
    if (!notif.read) {
      await fetch(`/api/users/notifications/${notif.id}`, {
        method: "PATCH",
        credentials: "same-origin",
      });
      setNotificationCount(Math.max(0, notificationCount - 1));
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    }

    // Navigate based on notification type
    switch (notif.type) {
      case "SWAP_REQUEST":
      case "SWAP_CONFIRMED":
      case "SWAP_CANCELLED":
      case "SWAP_RATED":
      case "PICKUP_CONFIRMED":
      case "CHAT_MESSAGE":
        if (notif.swapId) router.push(`/swaps/${notif.swapId}`);
        break;
      case "CREDITS_EARNED":
      case "CREDITS_SPENT":
      case "CREDITS_REFUNDED":
        router.push("/credits");
        break;
      default:
        break;
    }
  };

  if (!user) {
    return (
      <div className="min-h-screen bg-[#fff8e7]">
        <Header />
        <main className="max-w-2xl mx-auto px-4 py-10 text-center">
          <p className="text-gray-600">Please log in to view notifications.</p>
        </main>
      </div>
    );
  }

  const notifications = data?.notifications ?? [];
  const unread = data?.unreadCount ?? notificationCount;

  return (
    <div className="min-h-screen bg-[#fff8e7]">
      <Header />
      <main className="max-w-2xl mx-auto px-4 py-6">
        <div className="flex items-center justify-between mb-4">
          <h1 className="text-2xl font-bold text-[#333]">
            Notifications {unread > 0 && <span className="ml-2 text-base bg-red-500 text-white px-2 py-0.5 rounded-full">{unread}</span>}
          </h1>
          {notifications.length > 0 && (
            <Button variant="outline" onClick={markAllRead}>
              Mark all read
            </Button>
          )}
        </div>

        {isLoading ? (
          <p className="text-gray-500">Loading notifications...</p>
        ) : notifications.length === 0 ? (
          <p className="text-gray-500 text-center py-10">No notifications yet.</p>
        ) : (
          <ul className="space-y-3">
            {notifications.map((notif: any) => (
              <li
                key={notif.id}
                onClick={() => handleNotificationClick(notif)}
                className={`p-4 rounded-xl border shadow-sm cursor-pointer ${notif.read ? "bg-white" : "bg-orange-50 border-orange-200"}`}
              >
                <div className="flex items-start gap-3">
                  <span className="text-2xl">
                    {notif.type === "SWAP_REQUEST"
                      ? "🍽️"
                      : notif.type === "SWAP_CONFIRMED"
                        ? "✅"
                        : notif.type === "SWAP_CANCELLED"
                          ? "❌"
                          : notif.type === "SWAP_RATED"
                            ? "⭐"
                            : notif.type === "PICKUP_CONFIRMED"
                              ? "📦"
                              : notif.type === "CREDITS_EARNED"
                                ? "💰"
                                : notif.type === "CREDITS_SPENT"
                                  ? "💳"
                                  : notif.type === "CREDITS_REFUNDED"
                                    ? "↩️"
                                    : "🔔"}
                  </span>
                  <div className="flex-1">
                    <p className="font-semibold text-[#333]">{notif.title}</p>
                    <p className="text-sm text-gray-600">{notif.body}</p>
                    <p className="text-xs text-gray-400 mt-1">{formatDistanceToNow(new Date(notif.createdAt), { addSuffix: true })}</p>
                  </div>
                  {!notif.read && <span className="w-2.5 h-2.5 bg-red-500 rounded-full mt-1.5" />}
                </div>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}
