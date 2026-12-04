import type { Metadata } from "next";
import { Bricolage_Grotesque, Geist, JetBrains_Mono } from "next/font/google";

import { OfflineBanner } from "@/components/offline-banner";
import { SiteNav } from "@/components/site-nav";
import { Toaster } from "@/components/ui/sonner";
import { THEME_SCRIPT } from "@/lib/theme-script";

import "./globals.css";
import { Providers } from "./providers";

const display = Bricolage_Grotesque({
  variable: "--font-bricolage",
  subsets: ["latin"],
});

const sans = Geist({
  variable: "--font-geist",
  subsets: ["latin"],
});

const mono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Provenance",
  description: "Grounded, cited answers over private document workspaces.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${display.variable} ${sans.variable} ${mono.variable} h-full antialiased`}
      // The theme script sets data-theme before React hydrates.
      suppressHydrationWarning
    >
      <head>
        {/* A constant string (no user input): applies the stored theme before first paint. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="flex min-h-full flex-col">
        <a
          href="#main"
          className="sr-only z-50 rounded-full bg-action px-lg py-sm text-on-action focus:not-sr-only focus:fixed focus:top-sm focus:left-sm"
        >
          Skip to content
        </a>
        <Providers>
          <OfflineBanner />
          <SiteNav />
          {children}
        </Providers>
        {/* Outside Providers: SparkLayer isolates a stacking context, and toasts must stay above
            portaled dialogs. */}
        <Toaster />
      </body>
    </html>
  );
}
