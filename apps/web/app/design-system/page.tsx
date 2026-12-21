import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ThemeShortcut } from "../appearance";
import { PageTitle } from "../_ui/controls";
import { Main } from "../_ui/page";
import { SiteHeader } from "../_ui/site-header";
import { Foundations, LibraryExample, MusicExample } from "./examples";

export const metadata: Metadata = {
    title: "Design system · MeloList",
    robots: { index: false, follow: false },
};

export default function DesignSystemPage() {
    if (process.env.NODE_ENV !== "development") notFound();

    return (
        <>
            <SiteHeader guest>
                <nav className="ui-explore" aria-label="Design system sections">
                    <a href="#music">Music</a>
                    <a href="#library">Library</a>
                    <a href="#foundations">Foundations</a>
                </nav>
                <div className="ui-guest-actions">
                    <ThemeShortcut />
                </div>
            </SiteHeader>
            <Main className="ui-frame pb-12">
                <PageTitle>Design system</PageTitle>
                <p className="ui-hint">
                    Try MeloList’s controls with sample records. Only your theme
                    preference persists.
                </p>
                <MusicExample />
                <LibraryExample />
                <Foundations />
            </Main>
        </>
    );
}
