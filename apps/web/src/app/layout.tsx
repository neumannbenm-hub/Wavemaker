import type { Metadata, Viewport } from "next";
import { Averia_Serif_Libre, Source_Serif_4 } from "next/font/google";
import { NextIntlClientProvider } from "next-intl";
import { getLocale } from "next-intl/server";
import { ServiceWorkerRegister } from "@/components/sw-register";
import "./globals.css";

// Book N' Gather brand fonts, self-hosted by Next.js at build time (no runtime calls to Google).
const display = Averia_Serif_Libre({ subsets: ["latin"], weight: ["400", "700"], variable: "--font-averia", display: "swap" });
const body = Source_Serif_4({ subsets: ["latin"], weight: ["400", "600", "700"], variable: "--font-source-serif", display: "swap" });

export const metadata: Metadata = {
  title: "Book N' Gather Operations",
  description: "Operations for Book N' Gather rentals and hotels",
  manifest: "/manifest.webmanifest",
  icons: { icon: [{ url: "/icon.svg", type: "image/svg+xml" }, { url: "/brand/icon-192.png", sizes: "192x192" }], apple: "/brand/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#3e5264" },
    { media: "(prefers-color-scheme: dark)", color: "#141b21" },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  return (
    <html lang={locale} className={`${display.variable} ${body.variable}`}>
      <body className="min-h-screen antialiased">
        <NextIntlClientProvider>{children}</NextIntlClientProvider>
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
