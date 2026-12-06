import type { Metadata } from "next";
import DownloaderPage from "@/components/DownloaderPage";

export const metadata: Metadata = { title: "YouTube downloader" };

export default function Page() {
  return <DownloaderPage platform="youtube" />;
}
