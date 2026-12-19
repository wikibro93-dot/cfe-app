import { BottomNav } from "@/components/layout/BottomNav";

// Public feed preview (B3): the feed is browsable without signing in, so it
// has no AuthGuard here. The other sections (/post, /swaps, /notifications,
// /profile) keep their own AuthGuard layouts.
export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-stone-50">
      <main className="pb-24 max-w-lg mx-auto">
        {children}
      </main>
      <BottomNav />
    </div>
  );
}
