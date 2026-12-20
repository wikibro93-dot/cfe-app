import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { Providers } from "./providers";
import { Toaster } from "react-hot-toast";

// Self-hosted fonts (vendored woff2 in app/fonts/, OFL license).
// Replaces next/font/google: Turbopack fails the build when the Google Fonts
// fetch returns an unparseable URL, surfacing as
// "Module not found: Can't resolve '@vercel/turbopack-next/internal/font/google/font'".
// Local files remove the build-time network dependency entirely.
const nunito = localFont({
  src: [
    { path: "./fonts/nunito-latin-300-normal.woff2", weight: "300", style: "normal" },
    { path: "./fonts/nunito-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "./fonts/nunito-latin-500-normal.woff2", weight: "500", style: "normal" },
    { path: "./fonts/nunito-latin-600-normal.woff2", weight: "600", style: "normal" },
    { path: "./fonts/nunito-latin-700-normal.woff2", weight: "700", style: "normal" },
    { path: "./fonts/nunito-latin-800-normal.woff2", weight: "800", style: "normal" },
  ],
  variable: "--font-nunito",
  display: "swap",
});

const playfair = localFont({
  src: [
    { path: "./fonts/playfair-display-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "./fonts/playfair-display-latin-600-normal.woff2", weight: "600", style: "normal" },
    { path: "./fonts/playfair-display-latin-700-normal.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-playfair",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Community Food Exchange",
  description: "Share food, build community. Swap homemade dishes with neighbors worldwide.",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "CFE",
  },
  openGraph: {
    title: "Community Food Exchange",
    description: "Share food, build community",
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: "#16a34a",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${nunito.variable} ${playfair.variable}`}>
      <body className="font-nunito bg-stone-50 text-stone-900 antialiased">
        <Providers>
          {children}
          <Toaster
            position="top-center"
            toastOptions={{
              duration: 4000,
              style: {
                background: "#1c1917",
                color: "#fafaf9",
                borderRadius: "12px",
                fontSize: "14px",
                fontFamily: "var(--font-nunito)",
              },
              success: { iconTheme: { primary: "#16a34a", secondary: "#fff" } },
              error: { iconTheme: { primary: "#dc2626", secondary: "#fff" } },
            }}
          />
        </Providers>
      </body>
    </html>
  );
}
