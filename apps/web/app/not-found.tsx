import { PageNotice } from "./_ui/page";

export const metadata = { title: "Page not found · MeloList" };

export default function NotFound() {
    return (
        <PageNotice title="Page not found">
            This link may have changed or expired. Search for the music you were
            looking for.
        </PageNotice>
    );
}
