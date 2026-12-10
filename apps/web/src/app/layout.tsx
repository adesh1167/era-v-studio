import type { Metadata, Viewport } from "next";
import { Bebas_Neue, JetBrains_Mono, Space_Grotesk } from "next/font/google";
import { AuthProvider } from "@/components/AuthProvider";
import { MaintenanceBanner } from "@/components/MaintenanceBanner";
import { MissionProgressProvider } from "@/components/MissionProgressProvider";
import { MotionProvider } from "@/components/MotionProvider";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import "./globals.css";

const bebasNeue = Bebas_Neue({
  weight: "400",
  variable: "--font-bebas-neue",
  subsets: ["latin"],
});

const spaceGrotesk = Space_Grotesk({
  variable: "--font-space-grotesk",
  subsets: ["latin"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
});

const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(appUrl),
  title: {
    default: "Era V Studio — The Era V Farewell AI Selfie & Video Studio",
    template: "%s | Era V Studio",
  },
  description:
    "Create one last squad selfie with the outgoing West Coast heist crew or render a cinematic 1080p Chapter V to Chapter VI transition video.",
  keywords: [
    "Era V farewell selfie",
    "West Coast heist tribute AI",
    "open-world loading screen portrait",
    "chapter transition AI video",
    "gamer farewell tribute generator",
  ],
  openGraph: {
    type: "website",
    url: appUrl,
    title: "Era V Studio — One Last Selfie Before The Next Era",
    description:
      "Turn any selfie into 5 Era V Farewell portraits or a cinematic 1080p Chapter V → Chapter VI transition clip.",
    siteName: "Era V Studio",
  },
  twitter: {
    card: "summary_large_image",
    title: "Era V Studio — The Era V Farewell Tribute Studio",
    description:
      "Turn any selfie into 5 Era V Farewell portraits or a cinematic 1080p Chapter V → Chapter VI transition clip.",
  },
  other: {
    "color-scheme": "dark",
  },
};

export const viewport: Viewport = {
  themeColor: "#09090b",
  colorScheme: "dark",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${bebasNeue.variable} ${spaceGrotesk.variable} ${jetbrainsMono.variable} h-full antialiased`}
    >
      <body className="relative flex min-h-full flex-col bg-background text-foreground selection:bg-primary/30 selection:text-primary-pale">
        <div
          aria-hidden="true"
          className="hud-grain pointer-events-none fixed inset-0 z-50 opacity-50"
        />
        <MotionProvider>
          <AuthProvider>
            <MissionProgressProvider>
              <SiteHeader />
              <MaintenanceBanner />
              <main className="relative z-10 w-full min-w-0 flex-1">
                {children}
              </main>
              <SiteFooter />
            </MissionProgressProvider>
          </AuthProvider>
        </MotionProvider>
      </body>
    </html>
  );
}
