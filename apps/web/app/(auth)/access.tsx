import type { ComponentProps, ReactNode } from "react";
import Link from "next/link";
import { BrandLogo } from "../brand-logo";
import { Main } from "../_ui/page";
import { Field } from "../_ui/field";

export function Access({
    title,
    description,
    children,
}: {
    title: string;
    description: ReactNode;
    children: ReactNode;
}) {
    return (
        <Main className="ui-frame ui-access">
            <div>
                <Link
                    href="/"
                    aria-label="MeloList home"
                    className="inline-flex min-h-11 items-center mb-8"
                >
                    <BrandLogo />
                </Link>
                <h1 className="index-title">{title}</h1>
                <p className="mt-3 mb-6 text-muted text-body" role="status">
                    {description}
                </p>
                {children}
            </div>
        </Main>
    );
}

export function AccountField(props: ComponentProps<typeof Field>) {
    return (
        <Field
            required
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            {...props}
        />
    );
}
