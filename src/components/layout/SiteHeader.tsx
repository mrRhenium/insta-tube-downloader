import Image from "next/image";
import Link from "next/link";
import ThemeToggle from "@/components/layout/ThemeToggle";
import InstallButton from "@/components/pwa/InstallButton";

export default function SiteHeader() {
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-header backdrop-blur-md">
      <div className="mx-auto flex h-14 w-full max-w-3xl items-center justify-between px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5" aria-label="InstaTube home">
          <Image src="/assets/logo.png" alt="" width={36} height={36} priority className="h-9 w-9" />
          <span className="text-lg font-bold tracking-tight text-fg">
            Insta<span className="text-[#ff3d6e]">Tube</span>
          </span>
        </Link>
        <div className="flex items-center gap-2">
          <InstallButton />
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
