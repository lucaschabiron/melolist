import type { ReactNode } from "react";

export const metadata = {
    title: "Connect an app · MeloList",
    robots: { index: false, follow: false },
};

export default function ConnectLayout({ children }: { children: ReactNode }) {
    return children;
}
