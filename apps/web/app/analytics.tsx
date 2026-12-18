"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { trackPage } from "./lib/umami";

export function Analytics() {
    const pathname = usePathname();
    const previous = useRef<string | null>(null);
    useEffect(() => {
        if (previous.current === pathname) return;
        const from = previous.current;
        previous.current = pathname;
        trackPage(pathname, from);
    }, [pathname]);
    return null;
}
