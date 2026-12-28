import Link from "next/link";
import { Contact } from "../contact";
import { PageTitle } from "../../../_ui/controls";

export const metadata = {
    title: "Legal Notice · MeloList",
    description:
        "Publisher and hosting details, contact information and credits for MeloList’s catalogue and artwork.",
    alternates: { canonical: "/legal" },
};

export default function LegalNotice() {
    return (
        <>
            <PageTitle>Legal Notice</PageTitle>
            <p>
                <Link href="/">MeloList</Link> is an independent, non-commercial
                music service published in France by a private individual. The
                service is free, carries no advertising and generates no
                revenue.
            </p>

            <h2>Contact</h2>
            <p>
                Visitors, members and public authorities can contact the
                publisher in English or French at <Contact />. No account is
                required.
            </p>
            <p>
                For questions about personal data, see the{" "}
                <Link href="/privacy">Privacy Policy</Link>. To report unlawful
                content or a copyright infringement, follow the{" "}
                <Link href="/terms#report-a-problem">reporting procedure</Link>.
            </p>

            <h2>Hosting provider</h2>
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

            <h2>Corrections and right of reply</h2>
            <p>
                If a page names or identifies you, you can request a correction
                by sending the publisher the page link, the relevant passage and
                your proposed correction.
            </p>
            <p>
                <a href="https://www.legifrance.gouv.fr/loda/article_lc/LEGIARTI000049568614/">
                    Article 1-1 of France’s Law on Confidence in the Digital
                    Economy
                </a>{" "}
                sets out the rules for non-professional publishers and the
                procedure for exercising your right of reply.
            </p>

            <h2>Catalogue and artwork credits</h2>
            <p>
                Catalogue data comes from{" "}
                <a href="https://musicbrainz.org/doc/About/Data_License">
                    MusicBrainz
                </a>
                . Its core data is available under{" "}
                <a href="https://creativecommons.org/publicdomain/zero/1.0/">
                    CC0
                </a>{" "}
                and supplementary data under{" "}
                <a href="https://creativecommons.org/licenses/by-nc-sa/3.0/">
                    CC BY-NC-SA 3.0
                </a>
                . <a href="https://listenbrainz.org/">ListenBrainz</a> provides
                listening statistics.
            </p>
            <p>
                Album covers may come from the{" "}
                <a href="https://musicbrainz.org/doc/Cover_Art_Archive">
                    Cover Art Archive
                </a>
                . Artist pages may include material from Wikipedia, Wikimedia
                Commons and Deezer. Individual pages link to sources and licence
                details. Artwork and photographs remain the property of their
                respective rights holders.
            </p>
            <p>
                Apple and Apple Music are trademarks of Apple Inc., registered
                in the U.S. and other countries.
            </p>
        </>
    );
}
