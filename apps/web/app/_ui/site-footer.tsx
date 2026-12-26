import type { ReactNode } from "react";
import Link from "next/link";
import css from "./site-footer.module.css";

export function SiteFooter({ children }: { children?: ReactNode }) {
    return (
        <footer className={"ui-frame " + css.footer}>
            {children}
            <nav aria-label="Legal" className={css.legal}>
                <Link href="/legal">Legal Notice</Link>
                <Link href="/privacy">Privacy Policy</Link>
                <Link href="/terms">Terms of Use</Link>
            </nav>
        </footer>
    );
}
