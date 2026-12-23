import { BottomNav } from "@/components/layout/BottomNav";

// Public dish pages (like the public feed): browsable without signing in, so
// there is no AuthGuard here. The bottom nav is mounted so a signed-in user
// can get back to Feed / Swaps / Post / Credits / Profile from a dish page
// (B6). The dish page itself loads the session user into the store when it
// is empty, so the nav — which only renders for a signed-in user — appears
// there too. The dish page reserves pb-24 for the fixed nav.
export default function DishLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <BottomNav />
    </>
  );
}
