import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Offline" };

export default function OfflinePage() {
  return (
    <div className="flex flex-col items-center gap-3 px-2 py-16 text-center">
      <div className="text-5xl" aria-hidden>
        📡
      </div>
      <h1 className="m-0 text-2xl font-bold text-fg">You&apos;re offline</h1>
      <p className="m-0 max-w-sm text-muted">
        InstaTube needs an internet connection to look up and download videos. Check your connection and try again.
      </p>
      <Link
        href="/"
        className="mt-2 rounded-full bg-[#ff3d6e] px-6 py-3 font-semibold text-white no-underline"
      >
        Try again
      </Link>
    </div>
  );
}
