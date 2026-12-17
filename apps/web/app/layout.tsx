import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

const geistSans = localFont({
    src: "./fonts/GeistVF.woff",
    variable: "--font-geist-sans",
});

export const metadata: Metadata = {
    metadataBase: new URL("https://melolist.com"),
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
            <body className={geistSans.variable}>{children}</body>
        </html>
    );
}
