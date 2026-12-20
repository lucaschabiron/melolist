import { Main } from "../../_ui/page";
import { myLibrary } from "../my-library";
import { ReviewsTab } from "../profile/[handle]/profile-tabs";

export const metadata = { title: "Your reviews · MeloList" };

export default async function ReviewsPage() {
    const library = await myLibrary();
    return (
        <Main className="ui-frame pb-20">
            <ReviewsTab
                standalone
                initialItems={await library.all("reviews")}
                canManage
            />
        </Main>
    );
}
