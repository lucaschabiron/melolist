import { Main } from "../_ui/page";
import { PreviewLogin } from "../preview";
import { Suspense, type ReactNode } from "react";
// Render the requested return path in the first response. Static rendering
// would leave the Suspense fallback on screen if the JS bundle fails.
export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: true } };
export default function AuthLayout({ children }: { children: ReactNode }) {
    return (
        <Suspense
            fallback={
                <Main className="p-6">
                    <p role="status">Loading…</p>
                </Main>
            }
        >
            {process.env.NEXT_PUBLIC_PREVIEW_PR ? <PreviewLogin /> : children}
        </Suspense>
    );
}
