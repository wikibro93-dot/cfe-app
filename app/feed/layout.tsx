import { BottomNav } from "@/components/layout/BottomNav";

// The feed is a public, read-only preview: anonymous visitors can browse
// dishes here. Posting, swapping, messaging and the other sections stay
// behind AuthGuard in their own layouts, and the dish APIs never reveal an
// exact pickup address to anonymous visitors (see lib/public-feed.ts).
export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-stone-50">
      <main className="pb-24 max-w-lg mx-auto">
        {children}
      </main>
      <BottomNav />
    </div>
  );
}
