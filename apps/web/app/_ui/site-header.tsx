"use client";
import Link from "next/link";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { BrandLogo } from "../brand-logo";

export function SiteHeader({
    children,
    guest,
    pending,
}: {
    children: ReactNode;
    guest?: boolean;
    pending?: boolean;
}) {
    const bar = useRef<HTMLElement>(null);
    // Browser text size and safe areas can change the sticky bar's height.
    // Keep fragment navigation and the import toolbar below the measured edge.
    useLayoutEffect(() => {
        const header = bar.current!;
        const measure = () =>
            document.body.style.setProperty(
                "--header-height",
                header.offsetHeight + "px",
            );
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(header);
        return () => {
            observer.disconnect();
            document.body.style.removeProperty("--header-height");
        };
    }, []);
    return (
        <header
            ref={bar}
            className="ui-site-header"
            data-guest={guest || undefined}
            data-pending={pending || undefined}
        >
            <div className="ui-frame ui-header-row">
                <Link href="/" aria-label="MeloList home" className="ui-brand">
                    <BrandLogo width={130} className="w-28 md:w-[130px]" />
                </Link>
                {children}
            </div>
        </header>
    );
}
