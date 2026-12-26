import Link from "next/link";
import { Contact } from "../contact";
import { PageTitle } from "../../../_ui/controls";

export const metadata = {
    title: "Terms of Use · MeloList",
    description:
        "The rules for sharing music and reviews on MeloList, how to report a problem and how reports are handled.",
    alternates: { canonical: "/terms" },
};

export default function TermsOfUse() {
    return (
        <>
            <PageTitle>Terms of Use</PageTitle>
            <p>
                MeloList is a free, independent music diary and community. You
                can browse the catalogue without an account. When you create an
                account, you agree to these terms.
            </p>
            <h2>Your account and your audience</h2>
            <p>
                Use an email address you control, keep your password private and
                let me know if someone else gains access to your account. Choose
                a username you’re comfortable sharing.
            </p>
            <p>
                <strong>New profiles are public by default.</strong> Your
                published reviews can appear in search results. You can switch
                to a private profile in{" "}
                <Link href="/settings?tab=privacy">Settings → Privacy</Link>.
                The <Link href="/privacy">Privacy Policy</Link> explains who can
                see your activity and what stays private.
            </p>
            <h2>Sharing music and opinions</h2>
            <p>
                Strong opinions about music are welcome. Keep criticism focused
                on the music. Don’t harass, threaten or impersonate people, post
                hateful or unlawful material, or share someone’s private
                information without permission.
            </p>
            <p>
                Only upload text and images you have the right to share. Don’t
                post spam, manipulate ratings with fake accounts, bypass access
                controls or interfere with the service.
            </p>
            <h2>Your work stays yours</h2>
            <p>
                You keep the rights to your writing and images. You give me a
                non-exclusive, royalty-free, worldwide licence to store and copy
                them, resize images for display and show your contributions on
                MeloList to the audience allowed by your settings. This
                permission covers only running MeloList and ends when you delete
                the content or your account.
            </p>
            <h2 id="report-a-problem">Report a problem</h2>
            <p>
                Anyone can email <Contact /> in English or French. Include the
                exact page link, identify the item and explain why it breaks
                these rules or the law. For copyright concerns, identify the
                original work and your connection to it.
            </p>
            <p>
                For an illegal content report, include your name and email and
                confirm in good faith that the information is accurate and
                complete. You can omit identifying details when reporting
                suspected child sexual abuse or exploitation. Never download or
                forward that material.
            </p>
            <h2>How I handle reports</h2>
            <p>
                I review reports personally. If I can reach you, I’ll
                acknowledge your report and explain the outcome. I may remove
                content or restrict an account, depending on the seriousness of
                the harm and any repeated violations. I’ll explain the reason to
                the affected member where possible and lawful. If you think I
                made a mistake, reply with any context I missed and I’ll
                reconsider.
            </p>
            <h2>Leaving MeloList and changes to the service</h2>
            <p>
                You can permanently delete your account in{" "}
                <Link href="/settings?tab=account">
                    Settings → Account → Delete account
                </Link>
                . This also removes your library, posts and discussions on your
                posts.
            </p>
            <p>
                Features may change and the site may be unavailable at times.
                Keep a separate copy of anything you can’t afford to lose. I’ll
                announce significant changes to these terms on MeloList. French
                law applies, subject to any mandatory protections you have where
                you live. See the <Link href="/legal">Legal Notice</Link> for
                publisher and hosting details.
            </p>
        </>
    );
}
