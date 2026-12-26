import type { ComponentProps, ReactNode } from "react";
import Link from "next/link";
import { BrandLogo } from "../brand-logo";
import { Main } from "./page";
import { SiteFooter } from "./site-footer";
import { Field } from "./field";

export function Access({
    title,
    description,
    children,
}: {
    title: ReactNode;
    description: ReactNode;
    children: ReactNode;
}) {
    return (
        <div className="flex min-h-svh flex-col">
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
            <SiteFooter />
        </div>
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
