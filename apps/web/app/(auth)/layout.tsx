import { PreviewLogin } from "../preview";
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
            {process.env.NEXT_PUBLIC_PREVIEW_PR ? <PreviewLogin /> : children}
        </Suspense>
    );
}
