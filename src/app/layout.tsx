import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Outfit, Noto_Sans } from "next/font/google";
import "./globals.css";
import { TOKEN_HEX } from "@/lib/token-hex";
import { cn } from "@/lib/utils";
import { AppFrame } from "@/components/AppFrame";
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
  description: "Plan a week of meals at home. Your dishes and your rules, one plan for breakfast, lunch and dinner.",
  applicationName: "Food Planner",
  appleWebApp: { title: "Food Planner" },
};

export const viewport: Viewport = { themeColor: TOKEN_HEX.card };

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
        <AppFrame>{children}</AppFrame>
        <Toaster />
      </body>
    </html>
  );
}
