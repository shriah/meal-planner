import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Geist, Geist_Mono, Outfit, Noto_Sans } from "next/font/google";
import "./globals.css";
import { cn } from "@/lib/utils";
import { DatabaseGate } from "@/components/DatabaseGate";
import { SyncNotice } from "@/components/account/SyncNotice";
import { AppNav } from "@/components/plan/AppNav";
import { ReloadAfterRestore } from "@/components/settings/ReloadAfterRestore";
import { Toaster } from "sonner";

const notoSansHeading = Noto_Sans({subsets:['latin'],variable:'--font-heading'});

const outfit = Outfit({subsets:['latin'],variable:'--font-sans'});

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: { default: "Food Planner", template: "%s · Food Planner" },
  description: "Plan a week of Indian meals at home. Your dishes and your rules, one plan for breakfast, lunch and dinner.",
  applicationName: "Food Planner",
  appleWebApp: { title: "Food Planner" },
};

export const viewport: Viewport = { themeColor: "#ffffff" };

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={cn("h-full", "antialiased", geistSans.variable, geistMono.variable, "font-sans", outfit.variable, notoSansHeading.variable)}
    >
      <body className="min-h-full flex flex-col">
        <DatabaseGate>
          <AppNav />
          <SyncNotice />
          <main className="flex-1">
            {children}
          </main>
        </DatabaseGate>
        <ReloadAfterRestore />
        <footer className="mt-auto border-t px-4 py-4 text-xs text-muted-foreground flex gap-4 sm:px-8">
          <Link href="/settings" className="hover:text-foreground">Settings</Link>
          <Link href="/privacy" className="hover:text-foreground">Privacy</Link>
        </footer>
        <Toaster />
      </body>
    </html>
  );
}
