import { Suspense, type ReactNode } from "react";
export const metadata = { robots: { index: false, follow: true } };
export default function AuthLayout({ children }: { children: ReactNode }) {
    return (
        <Suspense
            fallback={
                <p role="status" className="p-6">
                    Loading…
                </p>
            }
        >
            {children}
        </Suspense>
    );
}
