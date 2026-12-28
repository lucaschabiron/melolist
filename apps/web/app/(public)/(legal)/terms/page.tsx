import Link from "next/link";
import { Contact } from "../contact";
import { LegalTitle } from "../legal-title";

export const metadata = {
    title: "Terms of Use · MeloList",
    description:
        "Read the rules for using MeloList, sharing reviews and reporting content.",
    alternates: { canonical: "/terms" },
};

export default function TermsOfUse() {
    return (
        <>
            <LegalTitle updated="2026-12-26">Terms of Use</LegalTitle>
            <p>
                MeloList is a free service for keeping a listening diary,
                organising a music collection and sharing reviews. You can
                browse the catalogue without an account. By creating an account,
                you agree to these terms.
            </p>

            <h2>Account security and privacy</h2>
            <p>
                Use an email address you control, keep your password
                confidential and contact MeloList promptly if you suspect
                unauthorised access. Choose a username you are comfortable
                sharing publicly.
            </p>
            <p>
                <strong>Profiles are public by default.</strong> Published
                reviews may appear in search results. You can make your profile
                private in{" "}
                <Link href="/settings?tab=privacy">Settings → Privacy</Link>.
                The <Link href="/privacy">Privacy Policy</Link> explains who can
                see your activity and what stays private.
            </p>

            <h2>Community standards</h2>
            <ul>
                <li>
                    Keep criticism focused on the music. Do not harass, threaten
                    or impersonate others, or publish hateful or unlawful
                    content.
                </li>
                <li>
                    Share only material you have the right to publish. Respect
                    other people’s privacy and obtain permission before sharing
                    personal information about them.
                </li>
                <li>
                    Do not post spam, use fake accounts to manipulate ratings,
                    bypass access controls or disrupt the service.
                </li>
            </ul>

            <h2>Rights in your content</h2>
            <p>
                You retain ownership of your writing and images. You grant the
                publisher a non-exclusive, worldwide, royalty-free licence to
                store and copy your contributions, resize images and display
                your content to the audience permitted by your settings.
            </p>
            <p>
                This licence applies solely to operating MeloList and ends when
                you delete the content or your account.
            </p>

            <h2 id="report-a-problem">Report a problem</h2>
            <p>
                Anyone can report content in English or French by emailing{" "}
                <Contact />. Include a direct link to the page, identify the
                content and explain why you believe it violates these terms or
                the law. For copyright claims, identify the original work and
                your relationship to it.
            </p>
            <p>
                For reports of illegal content, include your name and email
                address and confirm that you believe the information is accurate
                and complete. You may omit identifying details when reporting
                suspected child sexual abuse or exploitation. Never download or
                forward such material.
            </p>

            <h2>Moderation and appeals</h2>
            <p>
                The publisher reviews each report and, where contact details are
                available, acknowledges receipt and communicates the outcome.
                Depending on the severity of the violation and any previous
                incidents, the publisher may remove content or restrict an
                account.
            </p>
            <p>
                Affected members receive an explanation where possible and
                lawful. To request a review, reply to the decision with any
                relevant information.
            </p>

            <h2>Account deletion</h2>
            <p>
                You can permanently delete your account in{" "}
                <Link href="/settings?tab=account">
                    Settings → Account → Delete account
                </Link>
                . This also removes your library, posts and discussions on your
                posts.
            </p>

            <h2>Service changes and applicable law</h2>
            <p>
                Features may change and access may be interrupted. Keep a
                separate copy of content you want to preserve. MeloList will
                announce significant changes to these terms on the site.
            </p>
            <p>
                French law governs these terms, subject to any mandatory
                protections that apply where you live. The{" "}
                <Link href="/legal">Legal Notice</Link> provides publisher and
                hosting details.
            </p>
        </>
    );
}
