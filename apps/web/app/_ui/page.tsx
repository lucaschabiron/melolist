import type { ComponentProps, ReactNode } from "react";
import { ActionLink } from "./controls";

export function Main(props: Omit<ComponentProps<"main">, "id" | "tabIndex">) {
    return <main id="main-content" tabIndex={-1} {...props} />;
}

export function PageNotice({
    title,
    children,
    actions,
}: {
    title: string;
    children: ReactNode;
    actions?: ReactNode;
}) {
    return (
        <Main className="ui-frame ui-notice">
            <h1 className="index-title">{title}</h1>
            <p>{children}</p>
            <div className="ui-actions">
                {actions ?? (
                    <ActionLink href="/" tone="primary">
                        Go home
                    </ActionLink>
                )}
                <ActionLink href="/discover">Discover music</ActionLink>
            </div>
        </Main>
    );
}
