import type { ReactNode } from "react";
export const metadata = { robots: { index: false, follow: true } };
export default function AuthLayout({ children }: { children: ReactNode }) {
    return children;
}
