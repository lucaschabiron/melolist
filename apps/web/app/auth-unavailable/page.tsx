import { PageNotice } from "../_ui/page";
import { ActionLink } from "../_ui/controls";
export const metadata = { title: "Sign-in unavailable · MeloList" };

export default function AuthUnavailablePage() {
    return (
        <PageNotice
            title="Sign-in is temporarily unavailable"
            actions={
                <>
                    <ActionLink tone="primary" href="/">
                        Retry
                    </ActionLink>
                    <ActionLink href="/login">Go to sign in</ActionLink>
                </>
            }
        >
            MeloList couldn’t verify your session. Try again in a moment.
        </PageNotice>
    );
}
