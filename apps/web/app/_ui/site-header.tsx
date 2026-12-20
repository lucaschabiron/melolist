import Link from "next/link";
import type { ReactNode } from "react";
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
    return (
        <header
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
