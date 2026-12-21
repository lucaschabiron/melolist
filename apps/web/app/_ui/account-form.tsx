"use client";

import { useSyncExternalStore, type ComponentProps } from "react";

const subscribe = () => () => {};

// Until the submit handler is attached, native form submission must not
// navigate with credentials in the URL. This also covers a failed JS load.
export function AccountForm({
    children,
    ...props
}: Pick<
    ComponentProps<"form">,
    "children" | "onSubmit" | "className" | "noValidate"
>) {
    const ready = useSyncExternalStore(
        subscribe,
        () => true,
        () => false,
    );
    return (
        <form {...props} method="post">
            <noscript>
                <p>Enable JavaScript to use this form.</p>
            </noscript>
            <fieldset disabled={!ready} className="min-w-0">
                {children}
            </fieldset>
        </form>
    );
}
