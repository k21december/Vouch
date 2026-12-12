import "@/styles/globals.css";
import "@/styles/candidate.css";
import "@/styles/referrer.css";
import type { Viewport } from "next";
import { Outfit, Space_Grotesk } from "next/font/google";
import { Toaster } from "sonner";
import { ThemeProvider } from "@/lib/auth/ThemeProvider";
import AppShell from "@/components/layout/AppShell";
import AppBackground from "@/components/layout/AppBackground";
import PageTransition from "@/components/layout/PageTransition";
import SplashWrapper from "@/components/layout/SplashWrapper";

const outfit = Outfit({
  subsets: ["latin"],
  variable: "--font-outfit",
  display: "swap",
});

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-space",
  display: "swap",
});

// viewport-fit=cover lets env(safe-area-inset-*) report the notch/home-bar insets.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0b1220",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark" data-theme="navy">
      <body className={`${outfit.variable} ${spaceGrotesk.variable} antialiased`} suppressHydrationWarning>
        <ThemeProvider>
          <AppBackground>
            <AppShell>
              <SplashWrapper />
              <PageTransition>
                {children}
              </PageTransition>
            </AppShell>
          </AppBackground>
          <Toaster theme="dark" position="top-center" richColors />
        </ThemeProvider>
      </body>
    </html>
  );
}
