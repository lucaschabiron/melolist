import Link from "next/link";
import { Contact } from "../contact";
import { PageTitle } from "../../../_ui/controls";

export const metadata = {
    title: "Legal Notice · MeloList",
    description:
        "Who runs MeloList, how to get in touch and where the music data comes from.",
    alternates: { canonical: "/legal" },
};

export default function LegalNotice() {
    return (
        <>
            <PageTitle>Legal Notice</PageTitle>
            <h2>Who runs MeloList?</h2>
            <p>
                I run <Link href="/">MeloList</Link> from France as a personal
                project. It’s free to use, carries no advertising and earns no
                revenue.
            </p>
            <p>
                As a non-professional publisher, I list my hosting provider’s
                details under{" "}
                <a href="https://www.legifrance.gouv.fr/loda/article_lc/LEGIARTI000049568614/">
                    Article 1-1, II of France’s Law on Confidence in the Digital
                    Economy
                </a>
                . The <Link href="/privacy">Privacy Policy</Link> identifies who
                is responsible for personal data.
            </p>
            <h2>Hosting</h2>
            <p>
                <a href="https://railway.com/legal/terms">
                    Railway Corporation
                </a>
                <br />
                548 Market St, Suite 68956
                <br />
                San Francisco, CA 94104
                <br />
                United States
            </p>
            <h2>Contact and right of reply</h2>
            <p>
                You can reach me in English or French at <Contact />. Members,
                visitors and public authorities can use this address without a
                MeloList account.
            </p>
            <p>
                If a page names or identifies you, you can email me the page
                link, the passage in question and your proposed correction. If
                you wish to exercise your right of reply, the{" "}
                <a href="https://www.legifrance.gouv.fr/loda/article_lc/LEGIARTI000049568614/">
                    French rules on publication and replies
                </a>{" "}
                explain how to do so.
            </p>
            <p>
                For unlawful posts or copyright issues, see{" "}
                <Link href="/terms#report-a-problem">Report a problem</Link>.
            </p>
            <h2>Music data and artwork</h2>
            <p>
                MeloList uses{" "}
                <a href="https://musicbrainz.org/doc/About/Data_License">
                    MusicBrainz
                </a>{" "}
                catalogue data and{" "}
                <a href="https://listenbrainz.org/">ListenBrainz</a> listening
                statistics. MusicBrainz releases its core data under{" "}
                <a href="https://creativecommons.org/publicdomain/zero/1.0/">
                    CC0
                </a>{" "}
                and supplementary data under{" "}
                <a href="https://creativecommons.org/licenses/by-nc-sa/3.0/">
                    CC BY-NC-SA 3.0
                </a>
                .
            </p>
            <p>
                Album covers may come from the{" "}
                <a href="https://musicbrainz.org/doc/Cover_Art_Archive">
                    Cover Art Archive
                </a>
                . Artist pages may include material from Wikipedia, Wikimedia
                Commons and Deezer. Check the source links on each page for
                credits and licence details. The rights to artwork and
                photographs remain with their respective owners.
            </p>
        </>
    );
}
