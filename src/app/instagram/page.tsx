import type { Metadata } from "next";
import DownloaderPage from "@/components/downloader/DownloaderPage";

export const metadata: Metadata = { title: "Instagram downloader" };

export default function Page() {
  return <DownloaderPage platform="instagram" />;
}
