import type { Metadata } from "next";
import { IBM_Plex_Mono, Source_Serif_4, Sora } from "next/font/google";
import Script from "next/script";
import { GoogleAnalytics } from "@/components/google-analytics";
import { GoogleOneTap } from "@/components/google-one-tap";
import { SyncNudgeModal } from "@/components/sync-nudge-modal";
import { StudyOnboardingWizard } from "@/components/study-onboarding-wizard";
import { SpeedInsights } from "@vercel/speed-insights/next";
import "katex/dist/katex.min.css";
import "./globals.css";

const sora = Sora({
  variable: "--font-sora",
  subsets: ["latin"],
});

const sourceSerif = Source_Serif_4({
  variable: "--font-prose",
  subsets: ["latin"],
});

const plexMono = IBM_Plex_Mono({
  variable: "--font-plex-mono",
  weight: ["400", "500", "600"],
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL("https://thedesignround.com"),
  title: {
    default: "The Design Round – System Design & Machine Coding Prep",
    template: "%s | The Design Round",
  },
  description:
    "The Design Round (TDR) is a structured interview prep platform for system design and machine coding rounds. Practice with Arch30, Arch70, MaCo30, and more curated problem sheets.",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/logo-32.png", type: "image/png", sizes: "32x32" },
    ],
    apple: { url: "/logo-192.png", sizes: "192x192" },
  },
  openGraph: {
    title: "The Design Round – System Design & Machine Coding Prep",
    description: "Structured interview prep platform for system design and machine coding rounds.",
    url: "https://thedesignround.com",
    siteName: "The Design Round",
    locale: "en_US",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "The Design Round – System Design & Machine Coding Prep",
    description: "Structured interview prep platform for system design and machine coding rounds.",
  },
  alternates: {
    canonical: "https://thedesignround.com",
  },
};

import { ReadingDepthToastContainer } from "@/components/reading-depth-toast";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" data-theme="dark" className={`${sora.variable} ${sourceSerif.variable} ${plexMono.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <Script
          id="theme-initializer"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{
            __html: `
              try {
                let theme = window.localStorage.getItem('hld-theme') || 'dark';
                document.documentElement.setAttribute('data-theme', theme);
              } catch (e) {}
              
              window.addEventListener('pageshow', function (event) {
                if (event.persisted) {
                  try {
                    let theme = window.localStorage.getItem('hld-theme') || 'dark';
                    document.documentElement.setAttribute('data-theme', theme);
                  } catch (e) {}
                  window.dispatchEvent(new Event('hld-local-state-updated'));
                  window.dispatchEvent(new Event('tdr-auth-change'));
                  window.dispatchEvent(new Event('tdr-study-onboarding-change'));
                }
              });
            `,
          }}
        />
      </head>
      <body className="min-h-full flex flex-col overflow-x-hidden" suppressHydrationWarning>
        <GoogleAnalytics />
        <GoogleOneTap />
        <SyncNudgeModal />
        <StudyOnboardingWizard />
        <ReadingDepthToastContainer />
        {children}
        <SpeedInsights />
      </body>
    </html>
  );
}
