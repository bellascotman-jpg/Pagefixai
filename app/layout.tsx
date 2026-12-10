import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import "./product-upgrade.css";
import "./impact-upgrade.css";
import "./store-intelligence.css";
import "./premium-refresh.css";

const inter = Inter({ subsets: ["latin"], display: "swap" });
const siteUrl = process.env.APP_URL || "https://pagefixai.vercel.app";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "PageFixerAI — Evidence-led website diagnostics",
    template: "%s | PageFixerAI",
  },
  description: "Inspect public product pages and landing pages, find evidence-backed website issues, prioritize practical fixes and verify changes.",
  applicationName: "PageFixerAI",
  category: "technology",
  openGraph: {
    type: "website",
    siteName: "PageFixerAI",
    title: "PageFixerAI — Find what's breaking the customer journey",
    description: "Evidence-led website diagnostics with practical, verifiable fixes.",
    url: "/",
  },
  twitter: {
    card: "summary_large_image",
    title: "PageFixerAI — Evidence-led website diagnostics",
    description: "Inspect public pages, understand observable friction and prioritize practical fixes.",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1, "max-video-preview": -1 },
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={inter.className}>{children}</body>
    </html>
  );
}
