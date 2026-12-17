import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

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
    // Distinct URLs keep Chrome from reusing a cached bitmap after a theme change.
    icons: {
        apple: { url: "/apple-icon.png", sizes: "180x180", type: "image/png" },
        icon: [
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
    title: "MeloList",
    description: "Your music, catalogued.",
};

export default function RootLayout({
    children,
}: Readonly<{
    children: React.ReactNode;
}>) {
    return (
        <html lang="en">
            <body className={`${geistSans.variable} ${instrument.variable}`}>
                {children}
            </body>
        </html>
    );
}
