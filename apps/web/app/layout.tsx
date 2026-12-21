import { SkipLink } from "./_ui/skip-link";
import { PreviewBanner } from "./preview";
import { Analytics } from "./analytics";
import { Vitals } from "./vitals";
import { ThemeSync } from "./appearance";
import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import "./_ui/system.css";
import "./_ui/controls.css";
import "./_ui/music.css";
import "./_ui/navigation.css";

const geistSans = localFont({
    src: "./fonts/GeistVF.woff",
    variable: "--font-geist-sans",
});

const instrument = localFont({
    src: "./fonts/InstrumentSerif-Italic.ttf",
    style: "italic",
    weight: "400",
    variable: "--display-serif",
});

export const metadata: Metadata = {
    metadataBase: new URL("https://melolist.com"),
    icons: {
        apple: { url: "/apple-icon.png", sizes: "180x180", type: "image/png" },
        icon: [
            // Stable, unqualified icon for crawlers. Chrome uses the matching SVG below.
            { url: "/favicon.png", type: "image/png", sizes: "192x192" },
            {
                url: "/icon.svg?accord-light",
                type: "image/svg+xml",
                sizes: "any",
                media: "(prefers-color-scheme: light)",
            },
            {
                url: "/icon-dark.svg",
                type: "image/svg+xml",
                sizes: "any",
                media: "(prefers-color-scheme: dark)",
            },
        ],
    },
    verification: {
        google: process.env.GOOGLE_SITE_VERIFICATION,
        other: process.env.BING_SITE_VERIFICATION
            ? { "msvalidate.01": process.env.BING_SITE_VERIFICATION }
            : {},
    },
    title: "MeloList",
    description: "Your music, catalogued.",
};

// Set the palette before first paint, even on cached or signed-out pages.
const initTheme = `(()=>{
    let mode;
    try{mode=localStorage.getItem("melolist.theme")}catch{}
    const root=document.documentElement;
    const manual=mode==="dark"||mode==="light";
    root.dataset.preference=manual?mode:"system";
    root.dataset.theme=manual?mode:matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";
    const color=document.querySelector('meta[name="theme-color"]')??document.createElement("meta");
    color.name="theme-color";
    color.content=root.dataset.theme==="dark"?"#171512":"#fffbeb";
    if(!color.isConnected)document.head.appendChild(color);
})()`;

export default function RootLayout({
    children,
}: Readonly<{
    children: React.ReactNode;
}>) {
    return (
        <html lang="en" suppressHydrationWarning>
            <head>
                <link rel="preconnect" href="https://images.melolist.com" />
                <script dangerouslySetInnerHTML={{ __html: initTheme }} />
            </head>
            <body className={`${geistSans.variable} ${instrument.variable}`}>
                <SkipLink />
                <ThemeSync />
                <Vitals />
                {process.env.NEXT_PUBLIC_PREVIEW_PR ? (
                    <PreviewBanner
                        number={process.env.NEXT_PUBLIC_PREVIEW_PR}
                    />
                ) : (
                    <Analytics />
                )}
                {children}
            </body>
        </html>
    );
}
