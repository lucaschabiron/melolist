import type { ReactNode } from "react";
import { Main } from "../../_ui/page";
import css from "./legal.module.css";

// Render the catalogue shell with its search parameters, even without JavaScript.
export const dynamic = "force-dynamic";

export default function LegalLayout({ children }: { children: ReactNode }) {
    return (
        <Main className={css.document}>
            <p className={css.updated}>
                Legal pages updated{" "}
                <time dateTime="2026-12-28">28 December 2026</time>
            </p>
            {children}
        </Main>
    );
}
