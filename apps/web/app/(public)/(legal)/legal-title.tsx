import { PageTitle } from "../../_ui/controls";
import css from "./legal.module.css";

export function LegalTitle({
    updated,
    children,
}: {
    updated: string;
    children: string;
}) {
    return (
        <>
            <p className={css.updated}>
                Last updated{" "}
                <time dateTime={updated}>
                    {new Date(updated).toLocaleDateString("en-GB", {
                        dateStyle: "long",
                        timeZone: "UTC",
                    })}
                </time>
            </p>
            <PageTitle>{children}</PageTitle>
        </>
    );
}
