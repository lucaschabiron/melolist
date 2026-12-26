import Link from "next/link";
import { Contact } from "../contact";
import { PageTitle } from "../../../_ui/controls";

export const metadata = {
    title: "Privacy Policy · MeloList",
    description:
        "See who can view your music, how MeloList uses your data and how to manage or delete it.",
    alternates: { canonical: "/privacy" },
};

export default function PrivacyPolicy() {
    return (
        <>
            <PageTitle>Privacy Policy</PageTitle>
            <p>
                I’m <strong>Lucas Chabiron</strong>, the data controller for
                MeloList, a personal project based in France. Email me at{" "}
                <Contact />. I don’t sell your data or use it for advertising.
            </p>
            <h2>Who can see your music?</h2>
            <p>
                <strong>New profiles are public by default.</strong> Once you
                verify your email, anyone can see your username, bio, pinned
                albums and published reviews with their ratings. Search engines
                may index these pages. Members can also see your library and
                activity.
            </p>
            <p>
                Turn on <strong>Private profile</strong> in{" "}
                <Link href="/settings?tab=privacy">Settings → Privacy</Link> to
                limit your library, activity and reviews to approved followers.
                Existing followers keep access until you remove them. Members
                with your link may still see your username and photo. Post
                authors can see comments you leave on their posts. Going public
                accepts pending follow requests.
            </p>
            <p>
                <strong>Diary notes are private.</strong> Others may see that
                you listened to an album. Your email, details about individual
                physical copies and import drafts also stay private.
            </p>
            <h2>What I use and why</h2>
            <p>
                <strong>Our agreement.</strong> You can browse without an
                account. Sign-up requires a username, email address and password
                for verification, sign-in and recovery. MeloList stores a
                password hash.
            </p>
            <p>
                To provide the features you choose under the{" "}
                <Link href="/terms">Terms of Use</Link>, I use your optional
                photo, bio, location, preferences, ratings, listens, collection,
                rankings, posts, likes and follows. Public ratings can count
                towards charts. Recommendations reflect your activity, feedback
                and shared tastes with public listeners.
            </p>
            <p>
                <strong>Legitimate interests.</strong> I use IP addresses,
                browser details, request logs and reports to secure the site,
                fix errors and investigate abuse. Visit statistics help me
                improve the site.
            </p>
            <p>
                <strong>Legal obligations.</strong> I handle privacy requests
                and retain or disclose records when required by law.
            </p>
            <h2>Cookies and statistics</h2>
            <p>
                Session cookies keep you signed in. Your browser remembers
                choices such as your theme and library layout until you change
                them or clear site data. It also keeps some navigation choices
                for the tab session.
            </p>
            <p>
                Analytics requests pass through Cloudflare to my self-hosted{" "}
                <a href="https://docs.umami.is/docs/sessions">Umami</a>{" "}
                instance. Umami uses IP and browser information to group visits.
                It groups activity by signals such as sign-in, interest in music
                and possible automated traffic. Events include page categories,
                actions, referring sites, language and screen size. They exclude
                account IDs, searches, review text and rating values. MeloList
                skips these events and performance measurements when your
                browser signals Do Not Track or Global Privacy Control.
            </p>
            <h2>Who else receives data?</h2>
            <p>
                Railway hosts the app and database in Amsterdam. Processing can
                also take place outside the European Economic Area, including in
                the US.{" "}
                <a href="https://railway.com/legal/dpa">
                    Railway’s data processing terms
                </a>{" "}
                provide for the EU-US Data Privacy Framework where certification
                applies or EU standard contractual clauses otherwise. You can
                ask me for a copy of the applicable safeguards.
            </p>
            <p>
                <a href="https://documentation.mailjet.com/hc/en-us/articles/360042712274-Where-is-my-personal-data-stored">
                    Mailjet
                </a>{" "}
                delivers account emails. Image hosts receive connection details
                when your browser loads artwork. Streaming services receive
                requests when you follow their links. An authorised app can
                submit albums and ratings and check import progress. Only you
                can approve the import. Revoke access in{" "}
                <Link href="/settings?tab=apps">Settings → Apps</Link>.
            </p>
            <h2>Retention and deletion</h2>
            <p>
                I keep your profile, library and posts until you remove them or{" "}
                <Link href="/settings?tab=account">delete your account</Link>. A
                new sign-up can replace an unverified account after seven days.
                Import drafts expire after seven days. Applying a draft clears
                the submitted rows and keeps a summary until expiry. Search
                engines may keep old pages until they revisit them.
            </p>
            <p>
                Cloudflare forwards messages sent to the contact address to my
                mailbox at Purelymail. I keep reports while resolving them and
                any related dispute. Access to{" "}
                <a href="https://docs.railway.com/observability/logs">
                    Railway logs
                </a>{" "}
                depends on the hosting plan, up to 90 days.
            </p>
            <p>
                I keep detailed Umami analytics for one year. A daily job
                removes older event and session details. For long-term
                statistics, I keep only monthly totals for page views, actions,
                visits and sessions. These totals contain no visitor
                identifiers, browsing histories or device details. Older copies
                may remain in backups until those backups rotate out.
            </p>
            <h2>Your rights</h2>
            <p>
                Email <Contact /> to request access, correction, erasure,
                restriction or a portable copy where applicable. You can object
                to processing based on legitimate interests, withdraw any
                consent you gave and leave instructions for your data after
                death under French law. I may need to verify your identity. I
                normally respond within one month. You can complain to{" "}
                <a href="https://www.cnil.fr/fr/adresser-une-plainte">
                    France’s CNIL
                </a>{" "}
                or your local data protection authority.
            </p>
        </>
    );
}
