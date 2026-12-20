"use client";
import { usePathname } from "next/navigation";
import { PageNotice } from "../../../_ui/page";
import { ActionLink } from "../../../_ui/controls";

export default function MissingPage() {
    const path = usePathname();
    const handle = path.match(
        /^\/(?:profile|listener)\/([a-z0-9._]{2,30})$/i,
    )?.[1];
    if (handle)
        return (
            <PageNotice
                title="Profile unavailable"
                actions={
                    <ActionLink
                        tone="primary"
                        href={"/login?profile=" + encodeURIComponent(handle)}
                    >
                        Sign in
                    </ActionLink>
                }
            >
                This profile may be private. Sign in to check your access or
                request to follow.
            </PageNotice>
        );
    const [href, label] = path.startsWith("/guides/")
        ? ["/guides", "Listening guides"]
        : path.startsWith("/review/")
          ? ["/community", "Latest reviews"]
          : path.startsWith("/charts/")
            ? ["/charts", "Community charts"]
            : ["/", "Go home"];
    return (
        <PageNotice
            title="Page unavailable"
            actions={
                <ActionLink href={href} tone="primary">
                    {label}
                </ActionLink>
            }
        >
            This link may have changed or expired. Search for the music you were
            looking for.
        </PageNotice>
    );
}
