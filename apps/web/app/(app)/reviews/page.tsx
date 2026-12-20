import { myLibrary } from "../my-library";
import { ReviewsTab } from "../profile/[handle]/profile-tabs";

export default async function ReviewsPage() {
    const library = await myLibrary();
    return (
        <main className="ui-frame pb-20">
            <ReviewsTab
                standalone
                initialItems={await library.all("reviews")}
                canManage
            />
        </main>
    );
}
