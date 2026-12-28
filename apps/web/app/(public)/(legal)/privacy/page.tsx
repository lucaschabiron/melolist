import Link from "next/link";
import { PreviewPreference } from "../../../streaming/preview-preference";
import { Contact } from "../contact";
import { PageTitle } from "../../../_ui/controls";

export const metadata = {
    title: "Privacy Policy · MeloList",
    description:
        "Learn who can see your activity, how MeloList uses your personal data and how to exercise your rights.",
    alternates: { canonical: "/privacy" },
};

export default function PrivacyPolicy() {
    return (
        <>
            <PageTitle>Privacy Policy</PageTitle>
            <p>
                <strong>Lucas Chabiron</strong>, based in France, is the data
                controller for MeloList. For privacy enquiries, contact{" "}
                <Contact />. MeloList does not sell personal data or use it for
                advertising.
            </p>

            <h2>Profile visibility</h2>
            <p>
                <strong>Profiles are public by default.</strong> Once you verify
                your email, anyone can see your username, bio, pinned albums and
                published reviews, including their ratings. Search engines may
                index these pages. Other members can also see your library and
                activity.
            </p>
            <p>
                Enable <strong>Private profile</strong> in{" "}
                <Link href="/settings?tab=privacy">Settings → Privacy</Link> to
                limit your library, activity and reviews to approved followers.
                Existing followers retain access until you remove them. Making
                your profile public again accepts all pending follow requests.
            </p>
            <p>
                Members with a link to a private profile may still see the
                username and photo. Authors can see comments on their posts.
            </p>
            <p>
                <strong>Diary notes always stay private.</strong> Your listening
                activity may be visible to others. Your email address, import
                drafts and details of individual physical copies remain private.
            </p>

            <h2>How MeloList uses your data</h2>
            <p>
                <strong>Providing the service.</strong> You can browse the
                catalogue without an account. Registration requires a username,
                email address and password for verification, sign-in and account
                recovery.
            </p>
            <p>
                To fulfil the <Link href="/terms">Terms of Use</Link>, MeloList
                uses your profile details, preferences, ratings, listening
                history, collection, rankings, posts, likes and follows to
                provide the features you choose. Public ratings can contribute
                to charts. Recommendations draw on your activity, feedback and
                shared tastes with members who have public profiles.
            </p>
            <p>
                <strong>Legitimate interests.</strong> MeloList uses IP
                addresses, browser information, access logs and reports to
                protect accounts, resolve technical issues and investigate
                abuse. Usage statistics help improve the service.
            </p>
            <p>
                <strong>Legal obligations.</strong> MeloList handles privacy
                requests and retains or discloses records as required by law.
            </p>

            <h2>Cookies and audience measurement</h2>
            <p>
                Session cookies keep you signed in. Your browser saves your
                theme and library layout until you change them or clear site
                data. Some navigation preferences last only until you close the
                tab.
            </p>
            <p>
                MeloList uses IP addresses and browser information to group
                activity into visits. Statistics cover page categories, actions,
                referring sites, language and screen size. They also help
                distinguish signed-in activity, interest in music and suspected
                automated traffic. They exclude account identifiers, search
                terms, review text and individual rating values.
            </p>
            <p>
                MeloList skips audience and performance measurement when your
                browser sends a <strong>Do Not Track</strong> or{" "}
                <strong>Global Privacy Control</strong> signal.
            </p>

            <h2>Who receives your data</h2>
            <p>
                <strong>Hosting and delivery.</strong> Railway hosts MeloList
                and its database in Amsterdam. Network providers process
                connection details to deliver pages, protect the site and
                support audience measurement.
            </p>
            <p>
                <strong>Email.</strong> Email providers process addresses and
                message content to deliver account emails and forward enquiries
                to the publisher.
            </p>
            <p>
                <strong>External services.</strong> Image providers receive
                connection details when your browser loads artwork. Streaming
                services receive a request when you follow a link. Apps you
                authorise can submit albums and ratings and check import
                progress. Only you can approve an import. You can revoke access
                in <Link href="/settings?tab=apps">Settings → Apps</Link>.
            </p>

            <h2 id="apple-music-previews">Apple Music previews</h2>
            <p>
                When you select Preview, MeloList looks up a catalogue match.
                Your browser only loads Apple’s player if you allow it.
                If you’re signed in to Apple Music, Apple may link playback to
                your account. Closing the preview removes the player.
            </p>
            <p>
                MeloList saves your choice and its date in local storage on
                this browser. You can change or withdraw it here or in{" "}
                <Link href="/settings?tab=privacy#apple-music-previews">
                    Settings → Privacy
                </Link>
                .
            </p>
            <PreviewPreference />

            <h2>International transfers</h2>
            <p>
                Some providers may process data outside the European Economic
                Area, including in the United States.{" "}
                <a href="https://railway.com/legal/dpa">
                    Railway’s data processing terms
                </a>{" "}
                provide for the EU–US Data Privacy Framework where certification
                applies and EU standard contractual clauses otherwise. You can
                request a copy of the applicable safeguards.
            </p>

            <h2>How long data is kept</h2>
            <ul>
                <li>
                    <strong>Account and content.</strong> Your profile, library
                    and posts remain until you remove them or{" "}
                    <Link href="/settings?tab=account">
                        delete your account
                    </Link>
                    . A new registration can replace an unverified account after
                    seven days. Search engines may show older versions of public
                    pages until they revisit them.
                </li>
                <li>
                    <strong>Import drafts.</strong> Drafts expire after seven
                    days. Once you apply a draft, only a summary remains until
                    expiry.
                </li>
                <li>
                    <strong>Audience statistics.</strong> MeloList keeps
                    detailed visit records for one year. Older records are
                    removed daily. After that, only monthly totals for page
                    views, actions, visits and sessions remain. These totals
                    contain no visitor identifiers, browsing histories or device
                    details.
                </li>
                <li>
                    <strong>Service logs.</strong>{" "}
                    <a href="https://docs.railway.com/observability/logs">
                        Railway retains logs
                    </a>{" "}
                    for up to 90 days, depending on the hosting plan.
                </li>
                <li>
                    <strong>Reports.</strong> MeloList keeps reports until the
                    issue and any related dispute are resolved.
                </li>
            </ul>
            <p>Backups may contain deleted records until the backups expire.</p>

            <h2>Your rights</h2>
            <p>
                You can request access to your data, corrections, deletion,
                restrictions on processing or a portable copy where applicable.
                You can object to processing based on legitimate interests and
                withdraw any consent you have given. French law also allows you
                to leave instructions for your data after death.
            </p>
            <p>
                To exercise these rights, email <Contact />. MeloList may need
                to verify your identity and normally responds within one month.
                You can also lodge a complaint with{" "}
                <a href="https://www.cnil.fr/fr/adresser-une-plainte">
                    France’s data protection authority (CNIL)
                </a>{" "}
                or your local data protection authority.
            </p>
        </>
    );
}
