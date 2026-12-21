import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

type Tone = "primary" | "secondary" | "quiet" | "danger";

export function Button({
    tone = "primary",
    type = "button",
    className = "",
    ...props
}: ComponentProps<"button"> & { tone?: Tone }) {
    return (
        <button
            type={type}
            data-tone={tone}
            className={("ui-button " + className).trim()}
            {...props}
        />
    );
}

export function ActionLink({
    tone = "secondary",
    className = "",
    ...props
}: ComponentProps<typeof Link> & { tone?: Exclude<Tone, "danger"> }) {
    return (
        <Link
            data-tone={tone}
            className={("ui-button " + className).trim()}
            {...props}
        />
    );
}

export function PageTitle({
    children,
    actions,
}: {
    children: ReactNode;
    actions?: ReactNode;
}) {
    return (
        <div className="ui-page-title">
            <h1 className="index-title">{children}</h1>
            {actions && <div className="ui-page-actions">{actions}</div>}
        </div>
    );
}

export function EmptyState({
    title,
    children,
    action,
}: {
    title: string;
    children?: ReactNode;
    action?: ReactNode;
}) {
    return (
        <section className="ui-empty">
            <h2>{title}</h2>
            {children && <p>{children}</p>}
            {action}
        </section>
    );
}

export function Switch({
    checked,
    ...props
}: Omit<
    ComponentProps<"button">,
    "aria-checked" | "role" | "children" | "type"
> & { checked: boolean }) {
    return (
        <button
            type="button"
            className="ui-switch"
            role="switch"
            aria-checked={checked}
            {...props}
        >
            <span />
        </button>
    );
}

export function RetryNotice({
    children,
    onRetry,
    disabled,
}: {
    children: ReactNode;
    onRetry: () => void;
    disabled?: boolean;
}) {
    return (
        <div role="alert" className="ui-retry">
            <p>{children}</p>
            <Button tone="secondary" disabled={disabled} onClick={onRetry}>
                Try again
            </Button>
        </div>
    );
}
