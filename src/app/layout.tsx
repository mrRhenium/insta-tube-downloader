import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { Geist } from "next/font/google";
import { AntdRegistry } from "@ant-design/nextjs-registry";
import Providers from "@/components/providers/Providers";
import SiteHeader from "@/components/layout/SiteHeader";
import ServiceWorkerRegister from "@/components/pwa/ServiceWorkerRegister";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  applicationName: "InstaTube",
  appleWebApp: { capable: true, title: "InstaTube", statusBarStyle: "default" },
  formatDetection: { telephone: false },
  title: {
    default: "InstaTube – YouTube & Instagram downloader",
    template: "%s · InstaTube",
  },
  description:
    "Paste a YouTube, YouTube Music or Instagram Reel link and download the video or audio in every available quality. Built for mobile.",
};

export async function generateViewport(): Promise<Viewport> {
  const light = (await cookies()).get("theme")?.value === "light";
  return {
    width: "device-width",
    initialScale: 1,
    themeColor: light ? "#f4f4fa" : "#0b0b14",
  };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const theme = (await cookies()).get("theme")?.value === "light" ? "light" : "dark";

  return (
    <html lang="en" className={geistSans.variable} data-theme={theme} suppressHydrationWarning>
      <body>
        <AntdRegistry>
          <Providers initialTheme={theme}>
            {/* overflow-x-clip: glows wider than the screen must not make the page pan sideways. */}
            <div className="flex min-h-dvh flex-col overflow-x-clip">
              <SiteHeader />
              <main className="mx-auto w-full max-w-3xl flex-1 px-4 pb-10 pt-4 sm:px-6">{children}</main>
            </div>
          </Providers>
        </AntdRegistry>
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
