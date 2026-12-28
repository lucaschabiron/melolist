import type { ReactNode } from "react";
import { Main } from "../../_ui/page";
import css from "./legal.module.css";

// Render the catalogue shell with its search parameters, even without JavaScript.
export const dynamic = "force-dynamic";

export default function LegalLayout({ children }: { children: ReactNode }) {
    return <Main className={css.document}>{children}</Main>;
}
