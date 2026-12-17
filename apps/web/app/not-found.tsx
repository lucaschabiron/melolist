import Link from "next/link";
import { BrandLogo } from "./brand-logo";

export default function NotFound() {
    return (
        <main className="min-h-screen flex flex-col items-center justify-center px-6 text-center">
            <BrandLogo className="mb-10" />
            <h1 className="text-h2 font-semibold tracking-tight">
                Page not found
            </h1>
            <Link href="/" className="mt-6 text-[#ffbf74] hover:underline">
                Go to home
            </Link>
        </main>
    );
}
