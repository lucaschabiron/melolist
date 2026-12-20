"use client";
import {
    useLayoutEffect,
    useRef,
    type ReactNode,
    type ComponentProps,
} from "react";
import { Icon } from "./icons";
import css from "./dialog.module.css";

type DialogProps = {
    label: string;
    children: ReactNode;
    close: () => void;
    busy?: boolean;
};

export function Dialog({
    label,
    children,
    close,
    busy = false,
    ...props
}: DialogProps &
    Pick<
        ComponentProps<"dialog">,
        "className" | "onKeyDown" | "onClickCapture"
    >) {
    const ref = useRef<HTMLDialogElement>(null);
    useLayoutEffect(() => {
        const el = ref.current!;
        const opener = document.activeElement;
        const region = opener?.closest("article, section, main");
        const viewport = window.visualViewport;
        const fit = () => {
            if (!viewport) return;
            el.style.setProperty("--visible-height", viewport.height + "px");
            el.toggleAttribute("data-short", viewport.height < 500);
            el.style.setProperty("--visible-top", viewport.offsetTop + "px");
        };
        function resize() {
            fit();
            const field = document.activeElement;
            if (
                field &&
                el.contains(field) &&
                field.matches("textarea,input,select")
            ) {
                field.scrollIntoView({ block: "nearest" });
            }
        }
        fit();
        viewport?.addEventListener("resize", resize);
        viewport?.addEventListener("scroll", fit);
        el.showModal();
        el.querySelector<HTMLElement>("[data-initial-focus]")?.focus();
        return () => {
            el.close();
            viewport?.removeEventListener("resize", resize);
            viewport?.removeEventListener("scroll", fit);
            // Restore immediately for chained dialogs, then handle a removed
            // or temporarily disabled trigger after React commits the update.
            if (opener instanceof HTMLElement && opener.isConnected)
                opener.focus({ preventScroll: true });
            queueMicrotask(() => {
                if (
                    document.activeElement !== document.body ||
                    document.querySelector("dialog[open]")
                )
                    return;
                const target =
                    opener instanceof HTMLElement &&
                    opener.isConnected &&
                    !opener.matches(":disabled")
                        ? opener
                        : (region?.isConnected
                              ? region
                              : document.querySelector("main")
                          )?.querySelector<HTMLElement>(
                              "button:not(:disabled),a[href]",
                          );
                target?.focus({ preventScroll: true });
            });
        };
    }, []);
    return (
        <dialog
            ref={ref}
            aria-label={label}
            {...props}
            onFocusCapture={(event) => {
                const field = event.target;
                if (field.matches("textarea,input,select")) {
                    field.scrollIntoView({ block: "nearest" });
                }
            }}
            onCancel={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (!busy) close();
            }}
            onClick={(e) => {
                if (e.target === e.currentTarget && !busy) close();
            }}
        >
            {children}
        </dialog>
    );
}

export function Modal({
    wide = false,
    children,
    ...props
}: DialogProps & { wide?: boolean }) {
    return (
        <Dialog {...props} className={wide ? css.zoom : css.dialog}>
            <div>
                <button
                    type="button"
                    className={css.close}
                    disabled={props.busy}
                    onClick={props.close}
                    aria-label="Close"
                >
                    <Icon name="x" />
                </button>
                {children}
            </div>
        </Dialog>
    );
}

export function DialogForm({
    children,
    actions,
    notice,
    error,
    busy,
    onSave,
}: {
    children: ReactNode;
    actions: ReactNode;
    notice?: ReactNode;
    error?: string;
    busy: boolean;
    onSave: () => void | Promise<void>;
}) {
    return (
        <form
            className="ui-dialog-form"
            method="post"
            aria-busy={busy}
            onSubmit={(event) => {
                event.preventDefault();
                if (!busy) void onSave();
            }}
        >
            <div className="ui-dialog-body">
                <fieldset disabled={busy}>{children}</fieldset>
            </div>
            <div className="ui-dialog-footer">
                {notice && <p role="status">{notice}</p>}
                {error && <p role="alert">{error}</p>}
                <div className="ui-actions">{actions}</div>
            </div>
        </form>
    );
}
